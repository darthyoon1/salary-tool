// refresh-stale.mjs — ROTATING expiry re-check. Re-fetches ~1/7 of ACTIVE jobs per run,
// oldest-checked-first (by recrawled_at), so every active job is re-verified ~weekly.
// Catches EARLY deletions (jobs pulled before their expiry_date - confirmed common).
// Updates deleted_at/status/recrawled_at in jobs.json. Designed for unattended (cron) runs.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const FILE = "jobs.json";
const MAX_PER_RUN = 14000;      // FIXED cap: re-check at most this many oldest-checked active jobs per run.
                                // Keeps runtime ~constant (~95 min) regardless of DB growth, so we never
                                // hit the cloud 360-min limit. As the active set grows past 8000, rotation
                                // simply slows (each job re-checked less often) - graceful, not a cliff.
const DETAIL_DELAY_MS = 600;
const MAX_RATELIMIT_WAITS = 8;

const HEADERS = {
  "accept":"*/*","accept-language":"en-GB,en;q=0.9","content-type":"application/json",
  "mcf-client":"jobseeker","origin":"https://www.mycareersfuture.gov.sg",
  "referer":"https://www.mycareersfuture.gov.sg/",
  "user-agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
};
const BASE = "https://api.mycareersfuture.gov.sg";
const RATE_LIMIT_CODES = new Set([403,418,429]);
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
      await sleep(30000); continue;
    }
    if(res.status===200) return res;
    if(res.status===404 || res.status===410) return res;   // gone - valid signal, not an error
    if(RATE_LIMIT_CODES.has(res.status)){
      rateWaits++;
      if(rateWaits>MAX_RATELIMIT_WAITS) throw new Error(`${label}: rate-limited after ${rateWaits} waits.`);
      const waitMin = Math.min(2*rateWaits, 15);
      console.log(`  [${timeNow()}] Rate-limited (${res.status}). Waiting ${waitMin} min...`);
      await sleep(waitMin*60*1000); continue;
    }
    otherRetries++;
    if(otherRetries>3) throw new Error(`${label}: failed status ${res.status}`);
    await sleep(5000);
  }
}

// re-fetch one job; return updated fields (or mark gone if 404/410)
async function recheck(uuid){
  const res = await fetchWithRetry(`${BASE}/v2/jobs/${uuid}?updateApplicationCount=true`, { method:"GET", headers:HEADERS }, `job ${uuid}`);
  if(res.status===404 || res.status===410){
    // job removed entirely from MCF -> expired
    return { deleted_at: new Date().toISOString(), status: "expired", recrawled_at: new Date().toISOString(), gone:true };
  }
  const d = await res.json();
  const meta = d.metadata ?? {};
  return {
    deleted_at: meta.deletedAt ? String(meta.deletedAt) : null,
    status: meta.deletedAt ? "expired" : "active",       // ground truth: deletedAt set = not active
    recrawled_at: new Date().toISOString(),
    gone:false,
  };
}

async function main(){
  if(!existsSync(FILE)){ console.error("No jobs.json"); process.exit(1); }
  const jobs = JSON.parse(readFileSync(FILE,"utf8"));
  const byUuid = {};
  for(const j of jobs) byUuid[j.uuid] = j;

  // candidates: currently-active jobs, sorted oldest-checked-first
  const active = jobs.filter(j => j.status === "active");
  active.sort((a,b) => {
    const ta = a.recrawled_at || a.fetched_at || "";
    const tb = b.recrawled_at || b.fetched_at || "";
    return ta.localeCompare(tb);   // oldest timestamp first
  });
  const batchSize = Math.min(active.length, MAX_PER_RUN);   // FIXED cap (or all active if fewer)
  const batch = active.slice(0, batchSize);
  console.log(`[${timeNow()}] Active jobs: ${active.length}. Re-checking oldest ${batch.length} (cap ${MAX_PER_RUN}).`);
  if(batch.length){
    console.log(`  oldest recrawled_at in batch: ${batch[0].recrawled_at || batch[0].fetched_at || "?"}`);
    console.log(`  newest recrawled_at in batch: ${batch[batch.length-1].recrawled_at || "?"}`);
  }

  let nowExpired=0, stillActive=0, gone=0, errors=0;
  for(let i=0;i<batch.length;i++){
    const j = batch[i];
    try {
      const upd = await recheck(j.uuid);
      const wasActive = j.status === "active";
      Object.assign(byUuid[j.uuid], upd);
      if(upd.gone) gone++;
      if(upd.status === "expired"){ if(wasActive) nowExpired++; }
      else stillActive++;
    } catch(e){
      errors++;
      console.log(`  err ${j.uuid}: ${e.message}`);
    }
    await sleep(DETAIL_DELAY_MS);
    if((i+1) % 50 === 0){
      writeFileSync(FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
      console.log(`  [${timeNow()}] ${i+1}/${batch.length} re-checked. (newly-expired so far: ${nowExpired})`);
    }
  }
  writeFileSync(FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
  console.log(`\n[${timeNow()}] DONE. Re-checked ${batch.length}:`);
  console.log(`  newly expired (were active, now gone/deleted): ${nowExpired}`);
  console.log(`  still active: ${stillActive}`);
  console.log(`  removed from MCF (404/410): ${gone}`);
  console.log(`  errors: ${errors}`);
}

main().catch(err=>{
  console.log("\nStopped with error:", err.message, "\nProgress saved. Safe to re-run.");
  process.exit(1);
});
