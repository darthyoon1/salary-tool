// prune-pinecone.mjs (v2) - remove vectors of EXPIRED jobs from Pinecone, so JD matching
// only ever searches live listings (and the index stops growing forever).
// Finds rows with status != 'active' AND in_pinecone = true, deletes those ids from
// Pinecone in batches, then flips their flag to false. The flagged set shrinks as it
// works, so it is resumable: re-run until it reports "pruned 0".
//
// v2 fixes, after the 5 Jul run left 1,623 dead vectors behind:
//   1. fetch treats null data as a FAILURE (v1 treated it as "no rows left")
//   2. DONE requires TWO consecutive verified-empty fetches, not one empty response
//   3. retry exhaustion exits 1 (red run) instead of risking a false green
//   4. Pinecone deletes get retries
//   5. self-audit at the end: prints Pinecone count vs Supabase actives + 1
// Pair with the partial index idx_jobs_prune, or every fetch seq-scans the table.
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
// v2: null data (no error) counts as a failure. It is NOT proof of zero rows.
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

// Pinecone v8: deleteMany takes an options object { ids: [...] }.
// v2: retried, since a thrown delete used to kill the run mid-batch.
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

// Nightly self-audit: Pinecone total vs Supabase actives + 1 dummy.
// Advisory only: Pinecone stats can lag a few minutes after big deletes.
async function invariantCheck() {
  try {
    const { count, error } = await supabase
      .from("jobs")
      .select("uuid", { count: "exact" })
      .eq("status", "active")
      .eq("passes_filter", true)
      .limit(1);
    if (error || count == null) throw new Error(error ? error.message : "no count returned");
    const target = count + 1;
    const stats = await index.describeIndexStats();
    const pineCount = stats.totalRecordCount ?? stats.totalVectorCount;
    console.log(`INVARIANT: Pinecone ${Number(pineCount).toLocaleString()} vs target ${target.toLocaleString()} (actives + 1 dummy)`);
    if (Number(pineCount) === target) {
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
      // v2: one empty response is not proof. Verify with a second,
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
