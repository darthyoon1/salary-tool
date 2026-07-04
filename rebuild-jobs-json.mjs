// rebuild-jobs-json.mjs — Reconstruct jobs.json FROM Supabase (the source of truth in the cloud cron).
// Runs as step 1 of the cron pipeline. Reads ALL jobs (active AND expired), reshaped to the EXACT
// jobs.json field layout the downstream pipeline (fetch-new, refresh-stale, classify, migrate) expects.
// KEY mapping: Supabase 'mcf_seniority' -> jobs.json 'seniority'. Carries recrawled_at for rotation.
//
// PAGINATION: keyset (uuid > cursor), NOT offset (.range). Offset paging re-walks all prior rows on
// every page, so on a bloated Nano-tier table the deep pages crossed the statement timeout and killed
// the whole cron. Keyset is cheap at any depth. Retries added so a transient timeout no longer aborts.
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import "dotenv/config";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });
const OUTPUT = "jobs.json";
const page = 1000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const COLS = "uuid,title,company_name,company_uen,ssic_code,ssoc_code,salary_min,salary_max,salary_type,mcf_seniority,min_years_exp,employment_types,mcf_categories,salary_hidden,name_hidden,posting_date,expiry_date,description,job_url,deleted_at,status,fetched_at,recrawled_at";

// read ONE page after the given uuid cursor, with retry (transient Nano-tier timeouts no longer fatal)
async function readPage(after, attempt = 1) {
  let q = supabase
    .from("jobs")
    .select(COLS)
    .order("uuid", { ascending: true })   // STABLE keyset ordering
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

console.log("Rebuilding jobs.json from Supabase...");
let all = [], cursor = "";
while (true) {
  const data = await readPage(cursor);
  if (data.length === 0) break;
  all = all.concat(data);
  cursor = all[all.length - 1].uuid;   // next page starts after the last uuid seen
  process.stdout.write(`\r  read ${all.length}`);
  if (data.length < page) break;
}
console.log(`\n  total read: ${all.length}`);

// reshape Supabase rows -> EXACT jobs.json shape (the downstream pipeline reads these field names).
// Note: we OMIT the computed cols (family, seniority_tier, salary_midpoint, passes_filter,
// family_*) - classify + migrate recompute them. jobs.json never carried them anyway.
const jobs = all.map(r => ({
  uuid: r.uuid,
  title: r.title,
  company_name: r.company_name,
  company_uen: r.company_uen,
  ssic_code: r.ssic_code,
  ssoc_code: r.ssoc_code,
  salary_min: r.salary_min,
  salary_max: r.salary_max,
  salary_type: r.salary_type,
  seniority: r.mcf_seniority || [],            // MAP: mcf_seniority -> seniority
  mcf_categories: r.mcf_categories || [],
  employment_types: r.employment_types || [],
  min_years_exp: r.min_years_exp,
  salary_hidden: r.salary_hidden ?? false,
  name_hidden: r.name_hidden ?? false,
  posting_date: r.posting_date || null,
  expiry_date: r.expiry_date || null,
  fetched_at: r.fetched_at || null,
  description: r.description ?? null,
  job_url: r.job_url ?? null,
  deleted_at: r.deleted_at ?? null,
  status: r.status ?? "active",
  recrawled_at: r.recrawled_at ?? null,        // carry for refresh-stale rotation
}));

writeFileSync(OUTPUT, JSON.stringify(jobs, null, 2), "utf8");
console.log(`Wrote ${jobs.length} jobs to ${OUTPUT}.`);

// quick sanity
const active = jobs.filter(j => j.status === "active").length;
const withDesc = jobs.filter(j => j.description).length;
const withRecrawl = jobs.filter(j => j.recrawled_at).length;
console.log(`  active: ${active} | with description: ${withDesc} | with recrawled_at: ${withRecrawl}`);
