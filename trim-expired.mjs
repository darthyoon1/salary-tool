// trim-expired.mjs: delete EXPIRED jobs from Supabase so the jobs table does not grow forever
// (the free plan has a size limit). Runs LAST, after prune-pinecone.mjs.
//
// SAFE FILTER: only deletes rows that are BOTH
//   - status is not "active"   (the job is no longer listed on MCF), AND
//   - in_pinecone = false      (its vector is already removed from Pinecone, or it never had one)
// So it can never delete a live job, and never leaves an orphan vector in Pinecone.
// Rows where in_pinecone is empty (null) are left alone.
//
// If a deleted job is ever listed again on MCF, the next night's fetch-new sees it as new and
// fetches it again, so nothing is lost for good.
//
// Resumable and time-boxed: stops by TRIM_DEADLINE_MIN after pipeline start; the next run carries on.
//
//   cd C:\Users\yoonz\salary-tool
//   node trim-expired.mjs

import { createClient } from "@supabase/supabase-js";
import "dotenv/config";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const BATCH = 300;
const TRIM_DEADLINE_MIN = 345;     // stop well before GitHub's 360-minute limit
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PIPELINE_START = Number(process.env.PIPELINE_STARTED_AT) || Date.now();
const deadline = PIPELINE_START + TRIM_DEADLINE_MIN * 60 * 1000;

async function fetchBatch(attempt = 1) {
  const { data, error } = await supabase
    .from("jobs")
    .select("uuid")
    .neq("status", "active")
    .eq("in_pinecone", false)
    .limit(BATCH);
  if (error || !data) {
    const msg = error ? error.message : "null data with no error";
    if (attempt >= 8) throw new Error("Fetch failed too many times: " + msg);
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  fetch err (${msg}); waiting ${wait / 1000}s...`);
    await sleep(wait);
    return fetchBatch(attempt + 1);
  }
  return data;
}

async function deleteBatch(ids, attempt = 1) {
  // the same safe filter is repeated on the delete itself, in case a row changed in between
  const { error } = await supabase
    .from("jobs")
    .delete()
    .in("uuid", ids)
    .neq("status", "active")
    .eq("in_pinecone", false);
  if (error) {
    if (attempt >= 4) throw new Error("Delete failed too many times: " + error.message);
    console.log(`\n  delete err (${error.message}); retry ${attempt}...`);
    await sleep(3000 * attempt);
    return deleteBatch(ids, attempt + 1);
  }
}

console.log("Trimming expired rows (already out of Pinecone) from Supabase. Resumable.");
let total = 0, emptyStreak = 0, stopped = false;
const t0 = Date.now();

try {
  while (true) {
    if (Date.now() > deadline) { stopped = true; break; }
    const rows = await fetchBatch();
    if (rows.length === 0) {
      emptyStreak += 1;               // confirm "nothing left" twice before finishing
      if (emptyStreak >= 2) break;
      await sleep(3000);
      continue;
    }
    emptyStreak = 0;
    await deleteBatch(rows.map(r => r.uuid));
    total += rows.length;
    process.stdout.write(`\r  trimmed ${total.toLocaleString()} expired rows   `);
    await sleep(150);
  }
} catch (e) {
  console.error(`\nTRIM INCOMPLETE after ${total} rows: ${e.message}`);
  console.error("Safe to re-run; it carries on where it stopped.");
  process.exit(1);
}

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\n${stopped ? "TIME BUDGET REACHED. " : "DONE (verified twice). "}Trimmed ${total.toLocaleString()} expired rows in ${mins} min.`);
