// ad-key.mjs: the "repost fingerprint" for a job ad.
//
// Two ads with the same employer, the same title and word-for-word the same job text get the
// same key, so a reposted ad can be counted ONCE in pay numbers (Lowball's main idea; in run
// #158, 35% of newly fetched ads were reposts).
//
// The text is tidied first: HTML removed, common HTML codes turned back into characters,
// lower case, runs of spaces/newlines squashed to one space. Pay is NOT part of the key, so a
// repost with a changed salary still matches (the newest posting's pay is the one to use).
//
// Employer = company UEN if known, otherwise the company name (tidied).

import { createHash } from "node:crypto";

const ENTITIES = { "&nbsp;":" ", "&amp;":"&", "&lt;":"<", "&gt;":">", "&quot;":'"', "&#39;":"'", "&apos;":"'" };

export function tidyText(s){
  if(!s) return "";
  return String(s)
    .replace(/<[^>]*>/g, " ")                                         // drop HTML tags
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))   // &#8217; and the like
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&[a-z]+;|&#39;/gi, m => ENTITIES[m.toLowerCase()] ?? " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function adKey(job){
  const employer = (job.company_uen && String(job.company_uen).trim().toUpperCase()) || tidyText(job.company_name);
  const basis = `${employer}|${tidyText(job.title)}|${tidyText(job.description)}`;
  return createHash("sha1").update(basis).digest("hex");
}
