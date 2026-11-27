// update-all.mjs: ORCHESTRATOR for the cloud cron. Runs the full refresh pipeline in order,
// STOPS on any failure (so broken data never reaches Supabase). Shells out to each script via node.
//
// PIPELINE (cloud, Supabase-as-state):
//   0. rebuild-jobs-json.mjs  - reconstruct jobs.json FROM Supabase (cloud is stateless)
//   1. fetch-new.mjs          - incremental new-job discovery
//   2. refresh-stale.mjs      - rotating expiry re-check (1/7 of active jobs)
//   3. classify.mjs           - classify titles -> families
//   4. pm-reclassify.mjs      - JD-based PM reclassification (MUST run after classify)
//   5. migrate.mjs            - push to Supabase
//   6. compute-benchmarks.mjs - recompute benchmark table
//   7. embed-remaining-to-pinecone.mjs - embed any jobs missing embeddings -> Pinecone
//      (OPTIONAL: needs OPENAI_API_KEY + PINECONE_API_KEY in env; a failure here warns
//      but does not abort, because core data is already updated by this point)
//   8. prune-pinecone.mjs     - remove expired jobs' vectors from Pinecone (OPTIONAL)
//   9. trim-expired.mjs       - delete expired jobs already pruned from Pinecone, from Supabase
//      (OPTIONAL: keeps the jobs table from growing without bound. Safe filter means it only
//      ever deletes dead rows whose vectors are already gone. Runs LAST, after prune.)
//
// Any CORE step exiting non-zero aborts the whole run. Steps marked optional warn and continue.
//
// TIME BUDGET: GitHub stops the job at 360 min and throws away everything not yet in Supabase.
// So this file stamps the pipeline start time (PIPELINE_STARTED_AT) and the slow steps stop by:
//   fetch-new: discovery 120 min, detail fetching 240 min | refresh-stale (slow path): 270 min
//   trim-expired: 345 min. That leaves time for classify, migrate, benchmarks and Pinecone.

import { spawnSync } from "node:child_process";

const STEPS = [
  { name: "Rebuild jobs.json from Supabase", script: "rebuild-jobs-json.mjs" },
  { name: "Fetch new jobs",                  script: "fetch-new.mjs" },
  { name: "Refresh stale (expiry)",          script: "refresh-stale.mjs" },
  { name: "Classify",                        script: "classify.mjs" },
  { name: "PM reclassify",                   script: "pm-reclassify.mjs" },
  { name: "Migrate to Supabase",             script: "migrate.mjs" },
  { name: "Compute benchmarks",              script: "compute-benchmarks.mjs" },
  { name: "Embed new jobs to Pinecone",      script: "embed-remaining-to-pinecone.mjs", optional: true },
  { name: "Prune expired vectors (Pinecone)", script: "prune-pinecone.mjs", optional: true },
  { name: "Trim expired rows (Supabase)",    script: "trim-expired.mjs", optional: true },
];

const t0 = Date.now();
process.env.PIPELINE_STARTED_AT = String(t0);   // shared clock for every step's time budget
const stamp = () => new Date().toISOString();
console.log(`\n===== PIPELINE START ${stamp()} =====\n`);

for (let i = 0; i < STEPS.length; i++) {
  const { name, script, optional } = STEPS[i];
  const stepStart = Date.now();
  console.log(`\n----- [${i+1}/${STEPS.length}] ${name} (${script}) -----`);

  const result = spawnSync("node", [script], { stdio: "inherit" });

  if (result.error) {
    if (optional) {
      console.warn(`\n*** WARN: could not launch optional step ${script}: ${result.error.message}. Continuing.`);
      continue;
    }
    console.error(`\n*** ABORT: failed to launch ${script}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    if (optional) {
      console.warn(`\n*** WARN: optional step "${name}" failed (exit ${result.status}). Core data is already updated.`);
      console.warn(`*** Sweep manually with: node ${script}`);
      continue;
    }
    console.error(`\n*** ABORT at step ${i+1} (${name}): ${script} exited with code ${result.status}.`);
    console.error(`*** Pipeline stopped. Data NOT fully updated.`);
    process.exit(result.status || 1);
  }
  const mins = ((Date.now() - stepStart) / 60000).toFixed(1);
  console.log(`----- [${i+1}/${STEPS.length}] ${name}: done in ${mins} min -----`);
}

const totalMin = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\n===== PIPELINE COMPLETE ${stamp()} (total ${totalMin} min) =====`);
