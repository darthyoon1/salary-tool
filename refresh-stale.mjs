// refresh-stale.mjs (v2): keep each job's active/expired status up to date.
//
// FAST PATH (normal): fetch-new.mjs walks MCF's full listing every night and saves every live
//   job id to live-uuids.json. If that list is complete and from tonight:
//     - a job on the list is live: status "active" (and re-activated if we had it as expired)
//     - an "active" job NOT on the list has been taken down: status "expired"
//   No per-job calls to MCF, so this takes seconds instead of hours. Early deletions are caught
//   too, because a pulled job drops off the listing.
//   EXCEPTION (v2.1): if MCF's own job page, fetched AFTER the listing was taken, says the job is
//   closed, it stays closed. That fresher signal wins, as in the original pipeline.
//   (v2.2: "closed" now means closed at or after the latest posting; see isClosed below.)
//   The log prints how many, plus 5 examples with links, so the reason can be checked by hand.
//
// SLOW PATH (fallback): if the list is missing, incomplete, old, or suspiciously small, fall back
//   to v1's method: re-check the oldest-checked active jobs one by one (max 14,000), now with a
//   TIME BUDGET so it stops cleanly instead of running into GitHub's 6-hour limit.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const FILE = "jobs.json";
const LIVE_FILE = "live-uuids.json";
const MAX_PER_RUN = 14000;          // slow path: max jobs re-checked per run
const DETAIL_DELAY_MS = 600;
const MAX_RATELIMIT_WAITS = 8;
const REFRESH_DEADLINE_MIN = 270;   // slow path stops by this many minutes after pipeline start
const LIVE_MAX_AGE_HOURS = 12;      // live list must have been written within this many hours
const LIVE_MIN_SIZE = 10000;        // safety floor: a smaller "complete" list is treated as broken
                                    // (MCF lists far more than this; a tiny list would wrongly
                                    // expire almost everything)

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

const PIPELINE_START = Number(process.env.PIPELINE_STARTED_AT) || Date.now();
const refreshDeadline = PIPELINE_START + REFRESH_DEADLINE_MIN*60*1000;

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

async function recheck(uuid){
  const res = await fetchWithRetry(`${BASE}/v2/jobs/${uuid}?updateApplicationCount=true`, { method:"GET", headers:HEADERS }, `job ${uuid}`);
  if(res.status===404 || res.status===410){
    return { deleted_at: new Date().toISOString(), status: "expired", recrawled_at: new Date().toISOString(), gone:true };
  }
  const d = await res.json();
  const meta = d.metadata ?? {};
  if(meta.deletedAt && !isClosed(meta)) staleClosedIgnored++;
  return {
    deleted_at: isClosed(meta) ? String(meta.deletedAt) : null,
    status: isClosed(meta) ? "expired" : "active",
    recrawled_at: new Date().toISOString(),
    gone:false,
  };
}

// returns { ok, reason, set }
function loadLiveList(){
  if(!existsSync(LIVE_FILE)) return { ok:false, reason:"no live list file" };
  let live;
  try { live = JSON.parse(readFileSync(LIVE_FILE,"utf8")); }
  catch(e){ return { ok:false, reason:"live list unreadable: "+e.message }; }
  if(!live.complete) return { ok:false, reason:"live list incomplete ("+(live.note||"no detail")+")" };
  const ageH = (Date.now() - Date.parse(live.written_at)) / 3600000;
  if(!(ageH >= 0 && ageH <= LIVE_MAX_AGE_HOURS)) return { ok:false, reason:`live list is ${isNaN(ageH)?"undated":ageH.toFixed(1)+"h old"}` };
  const set = new Set(live.uuids || []);
  if(set.size < LIVE_MIN_SIZE) return { ok:false, reason:`live list has only ${set.size} jobs (safety floor ${LIVE_MIN_SIZE})` };
  return { ok:true, set, startedAt: live.started_at || live.written_at };
}

function fastPath(jobs, live, listingStartedAt){
  const now = new Date().toISOString();
  let confirmed=0, nowExpired=0, reactivated=0, alreadyExpired=0;
  let keptClosed=0, closedBeforeListing=0, closedAfterListing=0;
  const samples=[];
  for(const j of jobs){
    if(live.has(j.uuid)){
      if(j.status !== "active"){
        // was this "closed" status set by a job-page check made AFTER the listing was taken?
        const checkedAt = Date.parse(j.recrawled_at || j.fetched_at || "");
        if(listingStartedAt && checkedAt >= Date.parse(listingStartedAt)){   // unknown date counts as older
          keptClosed++;                                   // fresher MCF signal wins: stays closed
          if(j.deleted_at && Date.parse(j.deleted_at) < Date.parse(listingStartedAt)) closedBeforeListing++;
          else closedAfterListing++;
          if(samples.length < 5) samples.push(j);
          continue;
        }
        j.status = "active"; j.deleted_at = null; reactivated++;
      }
      j.recrawled_at = now;
      confirmed++;
    } else if(j.status === "active"){
      j.status = "expired";
      j.deleted_at = now;          // when we first saw it missing from the listing
      j.recrawled_at = now;
      nowExpired++;
    } else {
      alreadyExpired++;
    }
  }
  writeFileSync(FILE, JSON.stringify(jobs,null,2),"utf8");
  console.log(`[${timeNow()}] FAST PATH done (live list of ${live.size} jobs):`);
  console.log(`  confirmed live: ${confirmed}`);
  console.log(`  newly expired (no longer listed on MCF): ${nowExpired}`);
  console.log(`  re-activated (listed again): ${reactivated}`);
  console.log(`  already expired, unchanged: ${alreadyExpired}`);
  console.log(`  listed, but MCF's job page (checked tonight) says closed, kept closed: ${keptClosed}`);
  if(keptClosed){
    console.log(`    of these, closing date BEFORE tonight's listing started (${listingStartedAt}): ${closedBeforeListing}`);
    console.log(`    of these, closing date AFTER the listing started (closed during the run): ${closedAfterListing}`);
    console.log(`    examples (open the link to see what MCF shows):`);
    for(const j of samples){
      console.log(`    - ${j.title || "?"} | posted ${j.posting_date || "?"} | expiry ${j.expiry_date || "?"} | closed ${j.deleted_at || "?"} | ${j.job_url || j.uuid}`);
    }
  }
}

async function slowPath(jobs){
  const byUuid = {};
  for(const j of jobs) byUuid[j.uuid] = j;
  const active = jobs.filter(j => j.status === "active");
  active.sort((a,b) => (a.recrawled_at || a.fetched_at || "").localeCompare(b.recrawled_at || b.fetched_at || ""));
  const batch = active.slice(0, Math.min(active.length, MAX_PER_RUN));
  console.log(`[${timeNow()}] SLOW PATH: ${active.length} active. Re-checking oldest ${batch.length} (cap ${MAX_PER_RUN}), stopping within ${((refreshDeadline-Date.now())/60000).toFixed(0)} min.`);

  let nowExpired=0, stillActive=0, gone=0, errors=0, done=0, stopped=false;
  for(let i=0;i<batch.length;i++){
    if(Date.now() > refreshDeadline){ stopped = true; break; }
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
    done++;
    await sleep(DETAIL_DELAY_MS);
    if((i+1) % 50 === 0){
      writeFileSync(FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
      console.log(`  [${timeNow()}] ${i+1}/${batch.length} re-checked. (newly-expired so far: ${nowExpired})`);
    }
  }
  writeFileSync(FILE, JSON.stringify(Object.values(byUuid),null,2),"utf8");
  console.log(`\n[${timeNow()}] SLOW PATH done. Re-checked ${done} of ${batch.length}:`);
  console.log(`  newly expired: ${nowExpired} | still active: ${stillActive} | removed from MCF (404/410): ${gone} | errors: ${errors}`);
  console.log(`  reposted ads counted as open (old closed date ignored): ${staleClosedIgnored}`);
  if(stopped) console.log(`TIME BUDGET REACHED: the rest will be re-checked on the next run.`);
}

async function main(){
  if(!existsSync(FILE)){ console.error("No jobs.json"); process.exit(1); }
  const jobs = JSON.parse(readFileSync(FILE,"utf8"));
  const live = loadLiveList();
  if(live.ok) fastPath(jobs, live.set, live.startedAt);
  else {
    console.log(`[${timeNow()}] Live list not usable (${live.reason}). Using slow path.`);
    await slowPath(jobs);
  }
}

main().catch(err=>{
  console.log("\nStopped with error:", err.message, "\nProgress saved. Safe to re-run.");
  process.exit(1);
});
