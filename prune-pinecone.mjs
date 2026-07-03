// prune-pinecone.mjs — remove vectors of EXPIRED jobs from Pinecone, so JD matching
// only ever searches live listings (and the index stops growing forever).
// Finds rows with status != 'active' AND in_pinecone = true, deletes those ids from
// Pinecone in batches, then flips their flag to false. The flagged set shrinks as it
// works, so it is resumable: re-run until it reports "pruned 0".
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

// fetch a batch of expired-but-still-in-Pinecone rows, with retry
async function fetchBatch(attempt = 1) {
  const { data, error } = await supabase
    .from("jobs")
    .select("uuid")
    .neq("status", "active")
    .eq("in_pinecone", true)
    .limit(BATCH);
  if (error) {
    if (attempt > 8) throw new Error("Fetch failed too many times: " + error.message);
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  fetch err (${error.message}); waiting ${wait / 1000}s...`);
    await sleep(wait); return fetchBatch(attempt + 1);
  }
  return data || [];
}

// Pinecone v8: deleteMany takes an options object { ids: [...] } - confirmed from the SDK's
// own deleteMany.d.ts (same object-wrapper pattern as upsert's { records }).
async function deleteFromPinecone(ids) {
  await index.deleteMany({ ids });
}

console.log("Pruning expired jobs' vectors from Pinecone. Resumable.");

let total = 0;
const t0 = Date.now();

while (true) {
  const rows = await fetchBatch();
  if (rows.length === 0) break;
  const ids = rows.map(r => r.uuid);

  await deleteFromPinecone(ids);

  // unflag with retry; if it will not stick, STOP (otherwise the same batch loops forever)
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

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\nDONE. Pruned ${total.toLocaleString()} vectors of expired jobs in ${mins} min.`);
console.log("Re-run to confirm it reports pruned 0.");
