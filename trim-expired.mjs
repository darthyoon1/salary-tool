// trim-expired.mjs (v2): KEEP 90 DAYS OF CLOSED ADS (slim copy), then delete the full rows.
// Runs LAST, after prune-pinecone.mjs.
//
// WHY: the free Supabase plan has a 500 MB limit, and almost all of a job's size is its job text.
// So when an ad closes we keep a SLIM copy in job_history (title, employer, family, level, pay,
// dates, link, repost fingerprint; NO job text) and delete the full row from jobs.
// Closed ads older than 90 days are removed from job_history every night.
//
// SAFE FILTER (unchanged): only rows that are BOTH
//   - status is not "active"   (the job is no longer listed on MCF), AND
//   - in_pinecone = false      (its vector is already removed from Pinecone, or it never had one)
// Rows where in_pinecone is empty (null) are left alone.
//
// ORDER: copy to job_history FIRST, delete from jobs SECOND. If the copy fails, nothing is deleted
// that night (tried again the next night). If the job_history table does not exist yet, it warns
// and falls back to v1 (delete only), so the database can never fill up because of this step.
//
// Also logs the database size every night (needs the small db_size_mb() function; skipped if absent).
//
// Resumable and time-boxed: stops by TRIM_DEADLINE_MIN after pipeline start.
//
//   cd C:\Users\yoonz\salary-tool
//   node trim-expired.mjs

import { createClient } from "@supabase/supabase-js";
import "dotenv/config";
import { adKey } from "./ad-key.mjs";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const BATCH = 300;
const HISTORY_DAYS = 90;
const SIZE_WARN_MB = 420;          // warn well before the 500 MB free limit
const TRIM_DEADLINE_MIN = 345;     // stop well before GitHub's 360-minute limit
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PIPELINE_START = Number(process.env.PIPELINE_STARTED_AT) || Date.now();
const deadline = PIPELINE_START + TRIM_DEADLINE_MIN * 60 * 1000;

const COLS = "uuid,title,company_name,company_uen,family,seniority_tier,employment_types,salary_min,salary_max,salary_midpoint,salary_type,passes_filter,posting_date,expiry_date,deleted_at,recrawled_at,job_url,description";

const isMissingTable = (msg) => /job_history/i.test(msg || "") && /(does not exist|schema cache|could not find)/i.test(msg || "");

async function withRetry(label, fn, tries = 6) {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await fn();
    if (!error) return data;
    if (isMissingTable(error.message)) { const e = new Error(error.message); e.missingTable = true; throw e; }
    if (attempt >= tries) throw new Error(`${label} failed too many times: ${error.message}`);
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  ${label} err (${error.message}); waiting ${wait / 1000}s...`);
    await sleep(wait);
  }
}

function slimCopy(r) {
  return {
    uuid: r.uuid,
    ad_key: adKey(r),
    title: r.title ?? null,
    company_name: r.company_name ?? null,
    company_uen: r.company_uen ?? null,
    family: r.family ?? null,
    seniority_tier: r.seniority_tier ?? null,
    employment_types: r.employment_types ?? null,
    salary_min: r.salary_min ?? null,
    salary_max: r.salary_max ?? null,
    salary_midpoint: r.salary_midpoint ?? null,
    salary_type: r.salary_type ?? null,
    passes_filter: r.passes_filter ?? null,
    posting_date: r.posting_date ?? null,
    expiry_date: r.expiry_date ?? null,
    closed_at: r.deleted_at || r.recrawled_at || new Date().toISOString(),
    job_url: r.job_url ?? null,
  };
}

console.log(`Trimming closed ads: keep a slim ${HISTORY_DAYS}-day copy in job_history, delete the full row. Resumable.`);
let archived = 0, deleted = 0, purged = 0, emptyStreak = 0, stopped = false, historyOn = true;
const t0 = Date.now();

try {
  // 1. archive + delete closed jobs
  while (true) {
    if (Date.now() > deadline) { stopped = true; break; }
    const rows = await withRetry("fetch", () => supabase
      .from("jobs").select(historyOn ? COLS : "uuid")
      .neq("status", "active").eq("in_pinecone", false).limit(BATCH));
    if (!rows || rows.length === 0) {
      emptyStreak += 1;                       // confirm "nothing left" twice before moving on
      if (emptyStreak >= 2) break;
      await sleep(3000);
      continue;
    }
    emptyStreak = 0;
    const ids = rows.map(r => r.uuid);

    if (historyOn) {
      try {
        await withRetry("history copy", () => supabase.from("job_history").upsert(rows.map(slimCopy), { onConflict: "uuid" }));
        archived += rows.length;
      } catch (e) {
        if (!e.missingTable) throw e;         // a real failure: stop, delete nothing more tonight
        historyOn = false;
        console.log("\n  WARNING: table job_history not found, so closed ads are NOT being kept.");
        console.log("  Run the job_history SQL in the Supabase SQL Editor. Until then: delete only (old behaviour).");
      }
    }

    // same safe filter repeated on the delete itself, in case a row changed in between
    await withRetry("delete", () => supabase.from("jobs").delete()
      .in("uuid", ids).neq("status", "active").eq("in_pinecone", false));
    deleted += ids.length;
    process.stdout.write(`\r  kept ${archived.toLocaleString()} | deleted ${deleted.toLocaleString()} closed ads   `);
    await sleep(150);
  }

  // 2. remove history older than 90 days (by closing date)
  if (historyOn && !stopped) {
    const cutoff = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString();
    while (true) {
      if (Date.now() > deadline) { stopped = true; break; }
      const old = await withRetry("history fetch", () => supabase
        .from("job_history").select("uuid").lt("closed_at", cutoff).limit(BATCH));
      if (!old || old.length === 0) break;
      await withRetry("history delete", () => supabase.from("job_history").delete()
        .in("uuid", old.map(r => r.uuid)).lt("closed_at", cutoff));
      purged += old.length;
    }
  }
} catch (e) {
  console.error(`\nTRIM INCOMPLETE (kept ${archived}, deleted ${deleted}): ${e.message}`);
  console.error("Safe to re-run; it carries on where it stopped.");
  process.exit(1);
}

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\n${stopped ? "TIME BUDGET REACHED. " : "DONE (verified twice). "}Kept ${archived.toLocaleString()} closed ads in job_history, deleted ${deleted.toLocaleString()} full rows, removed ${purged.toLocaleString()} history rows older than ${HISTORY_DAYS} days, in ${mins} min.`);
if (!historyOn) console.log("History: OFF (job_history table missing).");

// 3. database size check (needs db_size_mb(); skipped quietly if it does not exist)
try {
  const { data, error } = await supabase.rpc("db_size_mb");
  if (!error && data != null) {
    const mb = Number(data);
    console.log(`Database size: ${mb.toFixed(0)} MB of 500 MB free limit${mb > SIZE_WARN_MB ? "   WARNING: getting close to the limit" : ""}.`);
  }
} catch { /* size check is optional */ }
