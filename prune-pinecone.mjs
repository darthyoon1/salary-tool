// prune-pinecone.mjs (v3) - remove vectors of EXPIRED jobs from Pinecone, so JD matching
// only ever searches live listings (and the index stops growing forever).
// Finds rows with status != 'active' AND in_pinecone = true, deletes those ids from
// Pinecone in batches, then flips their flag to false. The flagged set shrinks as it
// works, so it is resumable: re-run until it reports "pruned 0".
//
// v3 fixes (on top of v2's honest completion + red-on-exhaustion):
//   1. INVARIANT TARGET CORRECTED: the embed population is ALL active jobs,
//      not actives with passes_filter = true. Evidence: 4 Jul held at
//      72,749 all-actives + 1 while the filtered count was 71,007; 5 Jul
//      held at 67,837 all-actives + 1 while the filtered count was 66,214.
//      Comparing Pinecone to the filtered count produces a permanent false
//      MISMATCH of ~1,600.
//   2. The invariant count query gets retries and is backed by the partial
//      index idx_jobs_active (exact counts seq-scanned and hit the 8s
//      statement timeout without it).
// Pair with BOTH partial indexes: idx_jobs_prune and idx_jobs_active.
//
//   cd C:\Users\yoonz\salary-tool
//   node prune-pinecone.mjs

import { createClient } from "@supabase/supabase-js";
import { Pinecone } from "@pinecone-database/pinecone";
import "dotenv/config";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;
const PINECONE_KEY = process.env.PINECONE_API_KEY;
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_KEY, PINECONE_KEY })) {
  if (!v) { console.error("Missing env var:", k); process.exit(1); }
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const pc = new Pinecone({ apiKey: PINECONE_KEY });
const index = pc.index("salary-jobs");
const BATCH = 500;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// fetch a batch of expired-but-still-in-Pinecone rows, with retry.
// null data (no error) counts as a failure. It is NOT proof of zero rows.
async function fetchBatch(attempt = 1) {
  const { data, error } = await supabase
    .from("jobs")
    .select("uuid")
    .neq("status", "active")
    .eq("in_pinecone", true)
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

// Pinecone v8: deleteMany takes an options object { ids: [...] }. Retried.
async function deleteFromPinecone(ids, attempt = 1) {
  try {
    await index.deleteMany({ ids });
  } catch (e) {
    if (attempt >= 3) throw e;
    console.log(`\n  pinecone delete err (${e.message}); retry ${attempt}...`);
    await sleep(3000 * attempt);
    return deleteFromPinecone(ids, attempt + 1);
  }
}

// Nightly self-audit: Pinecone total vs ALL Supabase actives + 1 dummy.
// (All actives, NOT passes_filter = true: the embed step covers every live
// listing, including ones that fail the benchmark quality filter.)
// Advisory only: Pinecone stats can lag a few minutes after big deletes.
async function countAllActives(attempt = 1) {
  const { count, error } = await supabase
    .from("jobs")
    .select("uuid", { count: "exact" })
    .eq("status", "active")
    .limit(1);
  if (error || count == null) {
    const msg = error ? error.message : "no count returned";
    if (attempt >= 4) throw new Error(msg);
    console.log(`  count err (${msg}); retry ${attempt}...`);
    await sleep(3000 * attempt);
    return countAllActives(attempt + 1);
  }
  return count;
}

async function invariantCheck() {
  try {
    const actives = await countAllActives();
    const target = actives + 1;
    const stats = await index.describeIndexStats();
    const pineCount = Number(stats.totalRecordCount ?? stats.totalVectorCount);
    console.log(`INVARIANT: Pinecone ${pineCount.toLocaleString()} vs target ${target.toLocaleString()} (all actives + 1 dummy)`);
    if (pineCount === target) {
      console.log("INVARIANT PASS.");
    } else {
      console.log("INVARIANT MISMATCH. Pinecone stats can lag a few minutes after big deletes; re-check the dashboard later. If the mismatch persists, investigate before trusting JD matches.");
    }
  } catch (e) {
    console.log("Invariant check skipped (" + e.message + "). Not fatal; check the dashboard manually.");
  }
}

console.log("Pruning expired jobs' vectors from Pinecone. Resumable.");

let total = 0;
const t0 = Date.now();

try {
  let emptyStreak = 0;
  while (true) {
    const rows = await fetchBatch();

    if (rows.length === 0) {
      // One empty response is not proof. Verify with a second,
      // independent successful fetch before declaring done.
      emptyStreak += 1;
      if (emptyStreak >= 2) break;
      await sleep(3000);
      continue;
    }
    emptyStreak = 0;

    const ids = rows.map(r => r.uuid);

    // Order matters: delete from Pinecone FIRST, then unflag. If the flag
    // update fails, the next run re-deletes the same ids, which is harmless
    // (idempotent). The reverse order could orphan vectors forever.
    await deleteFromPinecone(ids);

    let ok = false;
    for (let a = 1; a <= 4 && !ok; a++) {
      const { error } = await supabase.from("jobs").update({ in_pinecone: false }).in("uuid", ids);
      if (!error) ok = true;
      else { console.log(`\n  flag update failed (${error.message}); retry ${a}...`); await sleep(3000 * a); }
    }
    if (!ok) {
      console.error("\nCould not unflag the last batch after retries. Stopping (safe to re-run later).");
      process.exit(1);
    }

    total += ids.length;
    process.stdout.write(`\r  pruned ${total.toLocaleString()} dead vectors   `);
    await sleep(150);
  }
} catch (e) {
  console.error(`\nPRUNE INCOMPLETE: ${e.message}`);
  console.error("Exiting red on purpose: an unfinished prune must never look like a green run.");
  console.error("Safe to re-run; the script resumes where it stopped.");
  process.exit(1);
}

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\nDONE (verified twice). Pruned ${total.toLocaleString()} vectors of expired jobs in ${mins} min.`);
await invariantCheck();
