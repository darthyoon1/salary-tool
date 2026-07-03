// compute-benchmarks.mjs — Read jobs from Supabase, compute salary benchmarks,
// write them into the `benchmarks` table (stamped with today's snapshot_date).
// Mirrors how the production cron will refresh benchmarks.
// UPDATED: benchmarks now computed on ACTIVE jobs only (status="active"), excluding expired.

import { createClient } from "@supabase/supabase-js";
import "dotenv/config";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("Missing SUPABASE_URL / SUPABASE_SECRET_KEY in .env"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const MIN_N = 30;
const TIERS = ["ENTRY","MID","SENIOR","LEAD"];

// --- 1. Read ACTIVE jobs from Supabase (keyset pagination + retries; offset paging on a
//        bloated table was timing out, and one timeout used to kill the whole step) ---
console.log("Reading jobs from Supabase...");
let all = [], cursor = "", page = 1000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function readPage(after, attempt = 1) {
  let q = supabase
    .from("jobs")
    .select("family, seniority_tier, salary_min, salary_max, salary_midpoint, passes_filter, status, uuid")
    .eq("status", "active")
    .order("uuid", { ascending: true })
    .limit(page);
  if (after) q = q.gt("uuid", after);
  const { data, error } = await q;
  if (error) {
    if (attempt > 8) { console.error("Read error (giving up):", error.message); process.exit(1); }
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  read error (${error.message}); waiting ${wait / 1000}s then retry (attempt ${attempt})...`);
    await sleep(wait);
    return readPage(after, attempt + 1);
  }
  return data || [];
}
while (true) {
  const data = await readPage(cursor);
  if (data.length === 0) break;
  all = all.concat(data);
  cursor = all[all.length - 1].uuid;
  process.stdout.write(`\r  read ${all.length}`);
  if (data.length < page) break;
}
console.log(`\n  total active read: ${all.length}`);

// --- 2. keep only ACTIVE filtered jobs, group by family and family×tier ---
const kept = all.filter(j => j.passes_filter && j.salary_midpoint != null && j.status === "active");
console.log(`  kept after filter (active only): ${kept.length}`);
console.log(`  (expired rows are excluded at source by the query now)`);

// linear interpolation to MATCH SQL percentile_cont (so pre-computed table == live RPC).
// Previously nearest-rank, which disagreed with the RPC and caused inconsistent medians.
function pctile(sortedArr, p){
  if(!sortedArr.length) return null;
  if(sortedArr.length===1) return sortedArr[0];
  const idx = p*(sortedArr.length-1);
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  if(lo===hi) return sortedArr[lo];
  // round to integer: table columns are int, and salaries don't need sub-dollar precision.
  // (the live RPC returns numeric; frontend rounds at display, so these stay consistent.)
  return Math.round(sortedArr[lo] + (sortedArr[hi]-sortedArr[lo])*(idx-lo));
}
function statsFor(rows){
  const mids = rows.map(r=>r.salary_midpoint).sort((a,b)=>a-b);
  const mins = rows.map(r=>r.salary_min).filter(x=>x!=null).sort((a,b)=>a-b);
  const maxs = rows.map(r=>r.salary_max).filter(x=>x!=null).sort((a,b)=>a-b);
  return {
    n: rows.length,
    p10: pctile(mids,0.10), p25: pctile(mids,0.25), p50: pctile(mids,0.50),
    p75: pctile(mids,0.75), p90: pctile(mids,0.90),
    median_min: pctile(mins,0.50), median_max: pctile(maxs,0.50),
  };
}

// group
const byFamily = {};
const byCell = {};
for (const j of kept) {
  if (!j.family || j.family === "UNCATEGORISED") continue;
  (byFamily[j.family] ||= []).push(j);
  const cellKey = j.family + "||" + (j.seniority_tier || "UNKNOWN");
  (byCell[cellKey] ||= []).push(j);
}

// --- 3. build benchmark rows ---
const today = new Date().toISOString().slice(0,10);
const benchRows = [];

// family-level (tier = 'ALL')
for (const [family, rows] of Object.entries(byFamily)) {
  const s = statsFor(rows);
  benchRows.push({ family, seniority_tier: "ALL", ...s, is_thin: s.n < MIN_N, snapshot_date: today });
}
// family×tier
for (const [cellKey, rows] of Object.entries(byCell)) {
  const [family, tierName] = cellKey.split("||");
  if (!TIERS.includes(tierName)) continue;
  const s = statsFor(rows);
  benchRows.push({ family, seniority_tier: tierName, ...s, is_thin: s.n < MIN_N, snapshot_date: today });
}

console.log(`  computed ${benchRows.length} benchmark rows (families + cells)`);

// --- 4. upsert into benchmarks (unique on family+tier+snapshot_date, so re-runnable today) ---
const { error: upErr } = await supabase
  .from("benchmarks")
  .upsert(benchRows, { onConflict: "family,seniority_tier,snapshot_date" });
if (upErr) { console.error("Upsert error:", upErr.message); process.exit(1); }
console.log(`  wrote ${benchRows.length} rows to benchmarks (snapshot ${today})`);

// --- 5. verify + preview ---
const { count } = await supabase.from("benchmarks").select("*", { count:"exact", head:true });
console.log(`\nbenchmarks table now has ${count} rows.`);
console.log("\nFamily-level medians (preview, ACTIVE only):");
const fam = benchRows.filter(r=>r.seniority_tier==="ALL").sort((a,b)=>b.p50-a.p50);
for (const r of fam) console.log(`  ${r.family.padEnd(18)} n=${String(r.n).padStart(5)}  P50=$${r.p50?.toLocaleString()}`);
