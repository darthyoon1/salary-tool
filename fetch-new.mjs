// fetch-new.mjs (v2): new-job discovery with a TIME BUDGET, so the nightly run always finishes.
//
// WHY v2: v1 stopped each category after 50 already-known jobs and had no time limit. When the
// backlog grew past what one night could fetch (~1 job/sec), the run hit GitHub's 6-hour limit,
// was cancelled before "Migrate to Supabase", lost the whole night's work, and repeated forever.
//
// PHASE 1: walk EVERY page of EVERY category (no early stop). This finds all genuinely-new jobs,
//          including an older backlog behind the newest ones, and records the full list of LIVE
//          job ids in live-uuids.json. refresh-stale.mjs uses that list to spot expired jobs
//          without calling MCF once per job. The list is only marked "complete" if every
//          category reached its natural last page with no errors.
// PHASE 2: fetch details for new jobs, NEWEST FIRST, taking turns across categories, and STOP
//          cleanly at the deadline. Unfetched jobs are picked up the next night. Exit code 0,
//          so the rest of the pipeline (incl. migrate) always runs and the night's work is saved.
//
// Deadlines count from PIPELINE_STARTED_AT (set by update-all.mjs), or from this script's own
// start if run on its own.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const OUTPUT_FILE = "jobs.json";
const LIVE_FILE = "live-uuids.json";
const DETAIL_DELAY_MS = 600;
const PAGE_DELAY_MS = 1500;
const MAX_PAGES_PER_CAT = 100;      // safety ceiling (100 pages x 100 = 10,000 jobs per category)
const MAX_RATELIMIT_WAITS = 8;
const DISCOVERY_DEADLINE_MIN = 120; // Phase 1 must end by this many minutes after pipeline start
const FETCH_DEADLINE_MIN = 240;     // Phase 2 stops by this many minutes after pipeline start
                                    // (leaves ~2 hours of the 6-hour limit for the other steps)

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

const PIPELINE_START = Number(process.env.PIPELINE_STARTED_AT) || Date.now();
const discoveryDeadline = PIPELINE_START + DISCOVERY_DEADLINE_MIN*60*1000;
const fetchDeadline = PIPELINE_START + FETCH_DEADLINE_MIN*60*1000;
const minsLeft = (deadline) => ((deadline - Date.now())/60000).toFixed(0);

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

// MCF keeps an OLD deletedAt when an employer reposts an ad (seen in run #157: 2,784 open ads,
// all "closed" before their latest posting date, e.g. closed 16 Jul, reposted 28 Nov).
// So a job counts as closed only if it was closed AT OR AFTER its latest posting.
// If either date is missing or unreadable, the closed mark is trusted (old behaviour).
function isClosed(meta){
  if(!meta.deletedAt) return false;
  const closed = Date.parse(meta.deletedAt);
  const posted = Date.parse(meta.newPostingDate);
  if(isNaN(closed) || isNaN(posted)) return true;
  return closed >= posted;
}
let staleClosedIgnored = 0;   // reposted ads whose old closed mark was ignored

// EXACT shape match to existing jobs.json records (unchanged from v1).
async function getJobDetail(uuid){
  const url = `${BASE}/v2/jobs/${uuid}?updateApplicationCount=true`;
  const res = await fetchWithRetry(url, { method:"GET", headers:HEADERS }, `job ${uuid}`);
  const d = await res.json();
  const company = d.postedCompany ?? d.hiringCompany ?? {};
  const meta = d.metadata ?? {};
  if(meta.deletedAt && !isClosed(meta)) staleClosedIgnored++;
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
    description: d.description ?? null,
    job_url: meta.jobDetailsUrl ?? null,
    deleted_at: isClosed(meta) ? String(meta.deletedAt) : null,
    status: isClosed(meta) ? "expired" : "active",
    recrawled_at: new Date().toISOString(),
  };
}

// take turns across categories: 1st newest of each, then 2nd newest of each, and so on
function interleave(lists){
  const out = [];
  const longest = Math.max(0, ...lists.map(l=>l.length));
  for(let k=0;k<longest;k++) for(const l of lists) if(k<l.length) out.push(l[k]);
  return out;
}

async function main(){
  console.log(`[${timeNow()}] NEW-JOB fetch (v2) starting. Discovery must end within ${minsLeft(discoveryDeadline)} min; detail fetching stops within ${minsLeft(fetchDeadline)} min.\n`);
  // a stale list from an earlier run must never be mistaken for tonight's
  writeFileSync(LIVE_FILE, JSON.stringify({ complete:false, written_at:new Date().toISOString(), note:"in progress", uuids:[] }),"utf8");

  const jobsArr = existsSync(OUTPUT_FILE) ? JSON.parse(readFileSync(OUTPUT_FILE,"utf8")) : [];
  const byUuid = {};
  for(const j of jobsArr) byUuid[j.uuid] = j;
  const knownBefore = Object.keys(byUuid).length;
  console.log(`Currently have ${knownBefore} jobs.\n`);

  // PHASE 1: full walk of every category (newest first), no early stop
  const discoveryStartedAt = new Date().toISOString();   // the listing reflects MCF from this time
  const live = new Set();          // every job id seen in tonight's listing = live on MCF
  const newPerCat = [];            // genuinely-new ids per category, newest first
  const claimed = new Set();       // so a job listed in two categories is only fetched once
  let complete = true;
  const problems = [];

  for(let i=0;i<CATEGORIES.length;i++){
    const cat = CATEGORIES[i];
    const mine = [];
    let page=0, seenThisCat=0, endedNaturally=false;
    try {
      while(page < MAX_PAGES_PER_CAT){
        if(Date.now() > discoveryDeadline) break;
        const data = await searchPage(cat, page);
        const results = data.results ?? [];
        for(const j of results){
          if(!j.uuid) continue;
          live.add(j.uuid); seenThisCat++;
          if(!byUuid[j.uuid] && !claimed.has(j.uuid)){ claimed.add(j.uuid); mine.push(j.uuid); }
        }
        if(results.length < 100){ endedNaturally = true; break; }   // last page reached
        page++;
        await sleep(PAGE_DELAY_MS);
      }
    } catch(e){
      problems.push(`${cat}: ${e.message}`);
    }
    if(!endedNaturally){
      complete = false;
      if(!problems.some(p=>p.startsWith(cat+":"))){
        problems.push(`${cat}: ${Date.now() > discoveryDeadline ? "discovery deadline reached" : "page ceiling reached"} before the last page`);
      }
    }
    newPerCat.push(mine);
    console.log(`  [${timeNow()}] [${i+1}/${CATEGORIES.length}] ${cat}: ${seenThisCat} listed, +${mine.length} new${endedNaturally?"":"  (INCOMPLETE)"}`);
    await sleep(PAGE_DELAY_MS);
  }

  writeFileSync(LIVE_FILE, JSON.stringify({
    complete, started_at:discoveryStartedAt, written_at:new Date().toISOString(),
    note: complete ? "full listing walked" : problems.join(" | "),
    uuids:[...live],
  }),"utf8");
  const totalNew = newPerCat.reduce((s,l)=>s+l.length,0);
  console.log(`\nPhase 1 done: ${live.size} live jobs listed, ${totalNew} new. Live list ${complete?"COMPLETE":"INCOMPLETE"}.`);
  if(!complete) for(const p of problems) console.log(`  - ${p}`);

  // PHASE 2: fetch details, newest first across categories, until the deadline
  const toFetch = interleave(newPerCat);
  console.log(`\nPhase 2: fetching up to ${toFetch.length} new jobs (stops within ${minsLeft(fetchDeadline)} min).\n`);
  let fetched=0, skipped=0, stoppedAt=null;
  for(let k=0;k<toFetch.length;k++){
    if(Date.now() > fetchDeadline){ stoppedAt = k; break; }
    const uuid = toFetch[k];
    try { byUuid[uuid] = await getJobDetail(uuid); fetched++; }
    catch(e){ skipped++; console.log(`  Skipping ${uuid}: ${e.message}`); }
    await sleep(DETAIL_DELAY_MS);
    if((k+1) % 25 === 0){
      writeFileSync(OUTPUT_FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
      console.log(`  [${timeNow()}] ${k+1}/${toFetch.length} new fetched, saved.`);
    }
  }
  writeFileSync(OUTPUT_FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
  const knownAfter = Object.keys(byUuid).length;
  console.log(`\n[${timeNow()}] DONE. Jobs: ${knownBefore} -> ${knownAfter} (+${fetched} fetched, ${skipped} skipped).`);
  console.log(`Reposted ads counted as open (old closed date before latest posting, ignored): ${staleClosedIgnored}`);
  if(stoppedAt !== null){
    console.log(`TIME BUDGET REACHED: stopped with ${toFetch.length - stoppedAt} new jobs still to fetch. They will be picked up on the next run.`);
  }
}

main().catch(err=>{
  console.log("\nStopped with error:", err.message);
  process.exit(1);
});
