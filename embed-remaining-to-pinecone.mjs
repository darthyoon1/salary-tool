// embed-remaining-to-pinecone.mjs — LEAN VERSION (Phase 3).
// Embeds jobs not yet in Pinecone (in_pinecone = false), ACTIVE only, and upserts the vectors
// to PINECONE ONLY. Supabase gets a 1-byte flag flip, never the vector itself (the old
// jd_embedding column is being dropped). Resumable: re-run until it reports "done 0".
// If a flag update fails right after a successful upsert, the next run re-embeds those few
// jobs - that costs pennies and Pinecone upserts are idempotent by id, so it is safe.
//
//   cd C:\Users\yoonz\salary-tool
//   node embed-remaining-to-pinecone.mjs

import { createClient } from "@supabase/supabase-js";
import { Pinecone } from "@pinecone-database/pinecone";
import "dotenv/config";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const PINECONE_KEY = process.env.PINECONE_API_KEY;
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_KEY, OPENAI_KEY, PINECONE_KEY })) {
  if (!v) { console.error("Missing env var:", k); process.exit(1); }
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const pc = new Pinecone({ apiKey: PINECONE_KEY });
const index = pc.index("salary-jobs");
const MODEL = "text-embedding-3-small";
const FETCH_CHUNK = 200;
const MAX_CHARS = 8000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// --- embed texts via OpenAI, retry on rate limits / transient errors ---
async function embed(texts, attempt = 1) {
  try {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "Authorization": "Bearer " + OPENAI_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input: texts }),
    });
    if (res.status === 429 || res.status >= 500) {
      if (attempt > 6) throw new Error("Too many retries (status " + res.status + ")");
      const wait = Math.min(60000, 2000 * Math.pow(2, attempt - 1));
      console.log(`\n  openai rate/err ${res.status}; waiting ${wait / 1000}s...`);
      await sleep(wait); return embed(texts, attempt + 1);
    }
    if (!res.ok) throw new Error("OpenAI error " + res.status + ": " + (await res.text()));
    const data = await res.json();
    return data.data.map(d => d.embedding);
  } catch (e) {
    if (attempt > 6) throw e;
    const wait = Math.min(60000, 2000 * Math.pow(2, attempt - 1));
    console.log(`\n  network err (${e.message}); waiting ${wait / 1000}s...`);
    await sleep(wait); return embed(texts, attempt + 1);
  }
}

// --- fetch a round of jobs still missing from Pinecone, with retry ---
async function fetchRound(attempt = 1) {
  const { data, error } = await supabase
    .from("jobs")
    .select("uuid, title, family, salary_midpoint, description")
    .eq("status", "active")
    .eq("in_pinecone", false)
    .not("description", "is", null)
    .limit(FETCH_CHUNK);
  if (error) {
    if (attempt > 8) throw new Error("Fetch failed too many times: " + error.message);
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  fetch err (${error.message}); waiting ${wait / 1000}s...`);
    await sleep(wait); return fetchRound(attempt + 1);
  }
  return data || [];
}

console.log("Embedding jobs not yet in Pinecone (flag-based, no vectors written to Supabase). Resumable.");

let totalDone = 0;
const t0 = Date.now();

while (true) {
  const jobs = await fetchRound();
  if (jobs.length === 0) break;

  const texts = jobs.map(j => (j.description || "").slice(0, MAX_CHARS) || " ");
  const vectors = await embed(texts);

  const records = jobs.map((j, k) => ({
    id: j.uuid,
    values: vectors[k],
    metadata: { title: j.title || "", family: j.family || "UNCATEGORISED", salary_midpoint: j.salary_midpoint || 0 },
  }));
  await index.upsert({ records });

  // flip the flag in ONE small update; retry a few times, and if it will not stick, STOP
  // (otherwise the loop would refetch and re-embed the same jobs forever)
  const ids = jobs.map(j => j.uuid);
  let flagged = false;
  for (let a = 1; a <= 4 && !flagged; a++) {
    const { error: flagErr } = await supabase.from("jobs").update({ in_pinecone: true }).in("uuid", ids);
    if (!flagErr) flagged = true;
    else { console.log(`\n  flag update failed (${flagErr.message}); retry ${a}...`); await sleep(3000 * a); }
  }
  if (!flagged) {
    console.error("\nCould not flag the last batch after retries. Stopping to avoid re-embedding in a loop.");
    console.error("Safe to re-run this script later - the vectors are already in Pinecone.");
    process.exit(1);
  }

  totalDone += jobs.length;
  const rate = totalDone / ((Date.now() - t0) / 1000);
  process.stdout.write(`\r  done ${totalDone.toLocaleString()}  |  ${rate.toFixed(1)}/s   `);
  await sleep(200);
}

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\n\nDONE. Embedded + flagged ${totalDone.toLocaleString()} jobs in ${mins} min.`);
console.log("Re-run to confirm it reports done 0.");
