// fetch-new.mjs — INCREMENTAL new-job discovery. Adapted from fetch-jobs.mjs.
// Walks each category newest-first, STOPS after 50 consecutive already-known UUIDs
// (we've reached old territory). Fetches details only for genuinely-new jobs. Appends to jobs.json.
// Designed to run unattended (cron). Reuses the EXACT getJobDetail shape from fetch-jobs.mjs.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const OUTPUT_FILE = "jobs.json";
const DETAIL_DELAY_MS = 600;
const PAGE_DELAY_MS = 1500;
const STOP_AFTER_KNOWN = 50;     // consecutive known UUIDs that means "reached old jobs"
const MAX_PAGES_PER_CAT = 100;   // hard ceiling safety
const MAX_RATELIMIT_WAITS = 8;

const HEADERS = {
  "accept":"*/*","accept-language":"en-GB,en;q=0.9","content-type":"application/json",
  "mcf-client":"jobseeker","origin":"https://www.mycareersfuture.gov.sg",
  "referer":"https://www.mycareersfuture.gov.sg/",
  "user-agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
};
const BASE = "https://api.mycareersfuture.gov.sg";
const RATE_LIMIT_CODES = new Set([403,418,429]);

const CATEGORIES = [
  "Accounting / Auditing / Taxation","Admin / Secretarial","Advertising / Media",
  "Architecture / Interior Design","Banking and Finance","Building and Construction",
  "Consulting","Customer Service","Design","Education and Training","Engineering",
  "Entertainment","Environment / Health","Events / Promotions","F&B","General Management",
  "General Work","Healthcare / Pharmaceutical","Hospitality","Information Technology",
  "Insurance","Legal","Logistics / Supply Chain","Manufacturing","Marketing / Public Relations",
  "Medical / Therapy Services","Others","Personal Care / Beauty","Precision Engineering",
  "Professional Services","Public / Civil Service","Purchasing / Merchandising",
  "Real Estate / Property Management","Repair and Maintenance","Risk Management",
  "Sales / Retail","Sciences / Laboratory / R&D","Security and Investigation","Social Services",
  "Telecommunications","Travel / Tourism","Wholesale Trade",
];

const sleep = ms => new Promise(r=>setTimeout(r,ms));
const timeNow = () => new Date().toLocaleTimeString();

async function fetchWithRetry(url, options, label){
  let rateWaits=0, otherRetries=0;
  while(true){
    let res;
    try { res = await fetch(url, options); }
    catch(netErr){
      otherRetries++;
      if(otherRetries>5) throw new Error(`${label}: network error - ${netErr.message}`);
      console.log(`  [${timeNow()}] ${label}: network blip, retry 30s (${otherRetries}/5)...`);
      await sleep(30000); continue;
    }
    if(res.status===200) return res;
    if(RATE_LIMIT_CODES.has(res.status)){
      rateWaits++;
      if(rateWaits>MAX_RATELIMIT_WAITS) throw new Error(`${label}: rate-limited (${res.status}) after ${rateWaits} waits.`);
      const waitMin = Math.min(2*rateWaits, 15);
      console.log(`  [${timeNow()}] Rate-limited (${res.status}) on ${label}. Waiting ${waitMin} min...`);
      await sleep(waitMin*60*1000); continue;
    }
    otherRetries++;
    if(otherRetries>3) throw new Error(`${label}: failed status ${res.status}`);
    await sleep(5000);
  }
}

async function searchPage(category, page){
  const url = `${BASE}/v2/search?limit=100&page=${page}`;
  const res = await fetchWithRetry(url, {
    method:"POST", headers:HEADERS,
    body: JSON.stringify({ sessionId:"", postingCompany:[], categories:[category], sortBy:["new_posting_date"] }),
  }, `${category} p${page}`);
  return res.json();
}

// EXACT shape match to existing jobs.json records (incl. description + job_url, captured up-front
// so new jobs are COMPLETE - no separate recrawl needed, PM reclassifier and links work immediately).
async function getJobDetail(uuid){
  const url = `${BASE}/v2/jobs/${uuid}?updateApplicationCount=true`;
  const res = await fetchWithRetry(url, { method:"GET", headers:HEADERS }, `job ${uuid}`);
  const d = await res.json();
  const company = d.postedCompany ?? d.hiringCompany ?? {};
  const meta = d.metadata ?? {};
  const salary = d.salary ?? {};
  return {
    uuid: d.uuid,
    title: d.title ?? null,
    company_name: company.name ?? null,
    company_uen: company.uen ?? null,
    ssic_code: company.ssicCode || company.ssicCode2020 || null,
    ssoc_code: d.ssocCode ?? null,
    salary_min: salary.minimum ?? null,
    salary_max: salary.maximum ?? null,
    salary_type: salary.type?.salaryType ?? null,
    seniority: (d.positionLevels ?? []).map(p=>p.position),
    mcf_categories: (d.categories ?? []).map(c=>c.category),
    employment_types: (d.employmentTypes ?? []).map(e=>e.employmentType),
    min_years_exp: d.minimumYearsExperience ?? null,
    salary_hidden: !!meta.isHideSalary,
    name_hidden: !!(meta.isHideEmployerName || meta.isHideHiringEmployerName),
    posting_date: meta.newPostingDate ? String(meta.newPostingDate).slice(0,10) : null,
    expiry_date: meta.expiryDate ? String(meta.expiryDate).slice(0,10) : null,
    fetched_at: new Date().toISOString(),
    description: d.description ?? null,                              // full HTML JD (PM reclassifier needs this)
    job_url: meta.jobDetailsUrl ?? null,                            // MCF listing link
    deleted_at: meta.deletedAt ? String(meta.deletedAt) : null,     // FULL timestamp, matching existing shape
    status: meta.deletedAt ? "expired" : "active",                  // ground-truth status from deletedAt
    recrawled_at: new Date().toISOString(),                         // mark it (consistent with recrawl-jd output)
  };
}

async function main(){
  console.log(`[${timeNow()}] INCREMENTAL fetch starting.\n`);
  const jobsArr = existsSync(OUTPUT_FILE) ? JSON.parse(readFileSync(OUTPUT_FILE,"utf8")) : [];
  const byUuid = {};
  for(const j of jobsArr) byUuid[j.uuid] = j;
  const knownBefore = Object.keys(byUuid).length;
  console.log(`Currently have ${knownBefore} jobs.\n`);

  // PHASE 1: discover NEW uuids per category, stopping when we hit old territory
  const newUuids = new Set();
  for(let i=0;i<CATEGORIES.length;i++){
    const cat = CATEGORIES[i];
    let page=0, consecutiveKnown=0, foundThisCat=0;
    while(page < MAX_PAGES_PER_CAT){
      const data = await searchPage(cat, page);
      const results = data.results ?? [];
      if(results.length===0) break;
      let stop=false;
      for(const j of results){
        if(!j.uuid) continue;
        if(byUuid[j.uuid] || newUuids.has(j.uuid)){
          consecutiveKnown++;
          if(consecutiveKnown >= STOP_AFTER_KNOWN){ stop=true; break; }
        } else {
          consecutiveKnown=0;          // reset run on a genuinely new one
          newUuids.add(j.uuid); foundThisCat++;
        }
      }
      if(stop) break;
      page++;
      await sleep(PAGE_DELAY_MS);
    }
    console.log(`  [${timeNow()}] [${i+1}/${CATEGORIES.length}] ${cat}: +${foundThisCat} new`);
    await sleep(PAGE_DELAY_MS);
  }
  console.log(`\nPhase 1 done: ${newUuids.size} new UUIDs discovered.\n`);

  // PHASE 2: fetch details for the new uuids only
  const toFetch = [...newUuids];
  let fetched=0;
  for(let k=0;k<toFetch.length;k++){
    const uuid = toFetch[k];
    try { byUuid[uuid] = await getJobDetail(uuid); fetched++; }
    catch(e){ console.log(`  Skipping ${uuid}: ${e.message}`); }
    await sleep(DETAIL_DELAY_MS);
    if((k+1) % 25 === 0){
      writeFileSync(OUTPUT_FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
      console.log(`  [${timeNow()}] ${k+1}/${toFetch.length} new fetched, saved.`);
    }
  }
  writeFileSync(OUTPUT_FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
  const knownAfter = Object.keys(byUuid).length;
  console.log(`\n[${timeNow()}] DONE. Jobs: ${knownBefore} -> ${knownAfter} (+${knownAfter-knownBefore} new).`);
}

main().catch(err=>{
  console.log("\nStopped with error:", err.message);
  console.log("Progress saved. Safe to re-run.");
  process.exit(1);
});
