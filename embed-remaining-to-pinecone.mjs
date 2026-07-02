// embed-remaining-to-pinecone.mjs
// Finds active jobs that have NO embedding yet (the last ~2k that didn't finish),
// embeds them via OpenAI, and upserts STRAIGHT TO PINECONE (skips Supabase to avoid
// the Nano-tier strain). Also writes the embedding back to Supabase is intentionally SKIPPED.
//
// Resumable: it re-checks Supabase for still-null embeddings each round. But since we are NOT
// writing back to Supabase, a job stays "null in Supabase" forever - so to avoid re-embedding
// the same jobs, we track which uuids we've done THIS run in memory, and we also check Pinecone.
// Simpler approach: we fetch null-embedding jobs, embed, push to Pinecone, and ALSO write the
// embedding back to Supabase so they stop showing as null. Writing 2k (not 55k) should be fine.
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
const FETCH_CHUNK = 200;   // small chunks - only ~2k jobs total, and gentle on the DB
const MAX_CHARS = 8000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// --- embed texts via OpenAI, retry on rate limits ---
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
      console.log(`\n  openai rate/err ${res.status}; waiting ${wait/1000}s...`);
      await sleep(wait); return embed(texts, attempt + 1);
    }
    if (!res.ok) throw new Error("OpenAI error " + res.status + ": " + (await res.text()));
    const data = await res.json();
    return data.data.map(d => d.embedding);
  } catch (e) {
    if (attempt > 6) throw e;
    const wait = Math.min(60000, 2000 * Math.pow(2, attempt - 1));
    console.log(`\n  network err (${e.message}); waiting ${wait/1000}s...`);
    await sleep(wait); return embed(texts, attempt + 1);
  }
}

// --- fetch a round of un-embedded jobs, with retry ---
async function fetchRound(attempt = 1) {
  const { data, error } = await supabase
    .from("jobs")
    .select("uuid, title, family, salary_midpoint, description")
    .eq("status", "active")
    .not("description", "is", null)
    .is("jd_embedding", null)
    .limit(FETCH_CHUNK);
  if (error) {
    if (attempt > 8) throw new Error("Fetch failed too many times: " + error.message);
    const wait = Math.min(30000, 2000 * attempt);
    console.log(`\n  fetch err (${error.message}); waiting ${wait/1000}s...`);
    await sleep(wait); return fetchRound(attempt + 1);
  }
  return data || [];
}

console.log("Embedding the remaining un-embedded jobs -> Pinecone (and back to Supabase). Resumable.");

let totalDone = 0;
const t0 = Date.now();

while (true) {
  const jobs = await fetchRound();
  if (jobs.length === 0) break;

  const texts = jobs.map(j => (j.description || "").slice(0, MAX_CHARS) || " ");
  const vectors = await embed(texts);

  // build Pinecone records
  const records = jobs.map((j, k) => ({
    id: j.uuid,
    values: vectors[k],
    metadata: { title: j.title || "", family: j.family || "UNCATEGORISED", salary_midpoint: j.salary_midpoint || 0 },
  }));
  // push to Pinecone (v8 format: { records })
  await index.upsert({ records });

  // also write back to Supabase so they stop showing as null (only ~2k writes, should be fine)
  for (let k = 0; k < jobs.length; k++) {
    const { error: upErr } = await supabase
      .from("jobs")
      .update({ jd_embedding: vectors[k] })
      .eq("uuid", jobs[k].uuid);
    if (upErr) {
      // if Supabase write fails (e.g. strain), keep going - Pinecone already has it.
      console.log(`\n  (supabase write skipped for ${jobs[k].uuid.slice(0,8)}: ${upErr.message})`);
    }
  }

  totalDone += jobs.length;
  const rate = totalDone / ((Date.now() - t0) / 1000);
  process.stdout.write(`\r  done ${totalDone.toLocaleString()}  |  ${rate.toFixed(1)}/s   `);
  await sleep(200);
}

const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`\n\nDONE. Embedded + pushed ${totalDone.toLocaleString()} remaining jobs in ${mins} min.`);
console.log("These are now in Pinecone AND back in Supabase. Re-run to confirm it reports 0.");
