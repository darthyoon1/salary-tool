// migrate.mjs — Load jobs.json + classified.json into Supabase `jobs` table.
// Joins by ARRAY INDEX (same build order). Computes seniority_tier, salary_midpoint,
// passes_filter. Inserts in batches with upsert (idempotent — safe to re-run).
// UPDATED: now reads description, job_url, status, deleted_at from jobs.json (post JD re-crawl).
// UPDATED: now pushes recrawled_at (needed for refresh-stale rotation in the cron).

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import "dotenv/config";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const jobs = JSON.parse(readFileSync("./jobs.json", "utf8"));
const classified = JSON.parse(readFileSync("./classified.json", "utf8"));
if (jobs.length !== classified.length) {
  console.error(`Length mismatch: jobs ${jobs.length} vs classified ${classified.length}. Stop.`);
  process.exit(1);
}
console.log(`Loading ${jobs.length} jobs...`);

// --- seniority tier logic (same as stats-seniority.mjs) ---
function tier(title, years){
  const t=(title||"").toLowerCase();
  if(/\bexecutive assistant\b/.test(t)) return "ENTRY";
  if(/\bpersonal assistant\b/.test(t)) return "ENTRY";
  if(/\bassistant to\b/.test(t)) return "ENTRY";
  if(/\bsecretary\b/.test(t) && !/\bcompany secretary\b/.test(t)) return "ENTRY";
  if(/\b(ceo|cfo|coo|cto|md|gm|director|chief)('s|s)\b/.test(t)) return "ENTRY";
  if(/\b(ceo|cfo|coo|cto|md)\s+assistant\b/.test(t)) return "ENTRY";
  if(/\bassistant\s+(general manager|managing director|vice president|vp|director|chief|head)\b/.test(t)) return "SENIOR";
  if(/\bassistant\s+manager\b/.test(t)) return "SENIOR";
  if(/\b(head|director|chief|vice president|vp|general manager|managing director|ceo|coo|cfo|cto|managing partner)\b/.test(t)) return "LEAD";
  if(/\b(intern|internship|trainee|fresh|graduate programme|entry level|entry-level|junior|jr)\b/.test(t)) return "ENTRY";
  let base;
  if(years==null) base="MID"; else if(years<=2) base="ENTRY"; else if(years<=10) base="MID"; else base="SENIOR";
  if(/\b(senior|sr|lead|principal)\b/.test(t) && (base==="ENTRY"||base==="MID")) base="SENIOR";
  return base;
}
// --- filter (same as stats.mjs) ---
const FLOOR=1500, RATIO_MAX=8, SPREAD_MAX=50000;
function passesFilter(j){
  if(!j.salary_min || !j.salary_max || j.salary_type!=="Monthly") return false;
  const mid=(j.salary_min+j.salary_max)/2;
  return mid>=FLOOR && j.salary_max<=j.salary_min*RATIO_MAX && (j.salary_max-j.salary_min)<=SPREAD_MAX;
}

// --- build rows ---
const rows = jobs.map((j, i) => {
  const c = classified[i];
  const mid = (j.salary_min && j.salary_max) ? Math.round((j.salary_min + j.salary_max)/2) : null;
  return {
    uuid: j.uuid,
    title: j.title,
    company_name: j.company_name,
    company_uen: j.company_uen,
    ssic_code: j.ssic_code,
    ssoc_code: j.ssoc_code,
    salary_min: j.salary_min,
    salary_max: j.salary_max,
    salary_type: j.salary_type,
    mcf_seniority: j.seniority || null,
    min_years_exp: j.min_years_exp,
    employment_types: j.employment_types || null,
    mcf_categories: j.mcf_categories || null,
    salary_hidden: j.salary_hidden ?? false,
    name_hidden: j.name_hidden ?? false,
    posting_date: j.posting_date || null,
    expiry_date: j.expiry_date || null,
    description: j.description ?? null,
    job_url: j.job_url ?? null,
    deleted_at: j.deleted_at ?? null,
    source: 'mcf',
    family: c.family,
    family_confidence: c.confidence,
    family_method: c.method,
    family_matched: c.matched || null,
    seniority_tier: tier(j.title, j.min_years_exp),
    salary_midpoint: mid,
    passes_filter: passesFilter(j),
    fetched_at: j.fetched_at || new Date().toISOString(),
    status: j.status ?? 'active',
    recrawled_at: j.recrawled_at ?? null,        // NEW: push for refresh-stale rotation (cron)
  };
});

// quick sanity report before pushing
const withDesc = rows.filter(r => r.description).length;
const expiredCount = rows.filter(r => r.status === "expired").length;
console.log(`  rows with description: ${withDesc}`);
console.log(`  rows marked expired: ${expiredCount}`);

// --- insert in batches with upsert ---
const BATCH = 500;
let done = 0, failed = 0;
for (let i = 0; i < rows.length; i += BATCH) {
  const batch = rows.slice(i, i + BATCH);
  const { error } = await supabase.from("jobs").upsert(batch, { onConflict: "uuid" });
  if (error) {
    failed += batch.length;
    console.error(`Batch ${i}-${i+batch.length} FAILED:`, error.message);
  } else {
    done += batch.length;
  }
  process.stdout.write(`\r  inserted ${done}/${rows.length}${failed?` (${failed} failed)`:""}`);
}
console.log(`\nDone. ${done} inserted, ${failed} failed.`);

// verify count
const { count } = await supabase.from("jobs").select("*", { count: "exact", head: true });
console.log(`Rows now in Supabase jobs table: ${count}`);
