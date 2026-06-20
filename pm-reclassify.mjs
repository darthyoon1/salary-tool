// pm-reclassify.mjs — POST-PASS: re-classify PM-ish jobs by JD content (density + title signals).
// Runs AFTER classify.mjs. Reads jobs.json + classified.json, overrides classified.json entries
// for PM titles when the JD/title signals CONFIDENTLY point to a domain. Leaves ambiguous ones alone.
//
// PIPELINE ORDER:  node classify.mjs   ->   node pm-reclassify.mjs   ->   node migrate.mjs
//
// Idempotent: re-running re-derives from scratch (it only overrides PM titles, marks method).

import { readFileSync, writeFileSync } from "node:fs";

const jobs = JSON.parse(readFileSync("./jobs.json", "utf8"));
const classified = JSON.parse(readFileSync("./classified.json", "utf8"));
if (jobs.length !== classified.length) {
  console.error(`Length mismatch: jobs ${jobs.length} vs classified ${classified.length}. Stop.`);
  process.exit(1);
}

const strip = (h) => (h||"").replace(/<[^>]+>/g," ").replace(/&[a-z]+;/g," ").replace(/\s+/g," ").trim().toLowerCase();

// ---- which titles are "PM-ish" (eligible for JD reclassification) ----
const PM_TITLE = /\bproject manager\b|\bproject engineer\b|\bproject coordinator\b|\bproject executive\b|\bproject director\b|\bproject lead\b|\bprogramme manager\b|\bprogram manager\b/i;

// ---- JD signals (v3, audited) ----
const JD_SIGNALS = {
  CONSTRUCTION: [
    [/\bbca\b|\bbtos\b|\bcorenet\b|\bptw\b|permit to work/g, 3],[/\bm&e\b|mechanical and electrical|\bacmv\b|\bhvac\b/g, 3],
    [/\bfit-?out\b|reinstatement|shop-?fitting|renovation|carpentry/g, 3],[/subcontractor|sub-con\b|main con\b|main contractor/g, 3],
    [/\bsite\b|site supervisor|site work|site progress/g, 2],[/piling|concrete|reinforced|formwork|scaffolding|facade|structural steel/g, 3],
    [/\bboq\b|bill of quantities|tender|\bqs\b|quantity survey/g, 2],[/building|construction|civil works|building works/g, 2],
    [/hdb|condo|residential project|commercial building/g, 2],[/hydraulic|plumbing|sanitary|ductwork|fire protection system/g, 2],
  ],
  TECH: [
    [/\bagile\b|\bscrum\b|\bsprint\b|\bsdlc\b|kanban/g, 3],[/software development|application development|\bapi\b|microservices/g, 3],
    [/\bdevops\b|\bci\/cd\b|deployment pipeline|\bcloud\b|\baws\b|\bazure\b/g, 3],[/\berp\b|\bsap\b implementation|software implementation/g, 2],
    [/\bit project\b|\bict\b|\bit application|information technology|digital transformation/g, 3],[/developer|programming|codebase|technical architecture|cybersecurity/g, 2],
  ],
  ENGINEERING: [
    [/commissioning|process engineering|production line|manufacturing process/g, 3],[/\bplant\b|machinery|equipment design|automation|control system/g, 2],
    [/mechanical engineering|electrical engineering|process improvement/g, 2],[/\bnpi\b|new product introduction/g, 2],
  ],
  MARKETING_COMMS: [
    [/\bbrand\b|branding|advertising campaign|creative direction/g, 3],[/social media|content creation|marketing campaign|visual display/g, 2],
    [/\bmice\b|exhibition|roadshow|event management|event activation/g, 2],
  ],
  FINANCE_ACCT: [[/project costing|project accounting|cost control.*budget|financial reporting/g, 3],[/\bwip\b|work in progress.*account/g, 2]],
};
// ---- TITLE signals (v3, greedy words removed) ----
const TITLE_SIGNALS = {
  TECH: [/\bit\b|\bict\b|software|\bapplication\b|\bdigital\b|\bdata\b|analytics|cyber|\bcloud\b|\berp\b|\bsap\b|developer|\bai\b|\baiot\b|\bml\b|\bpmo\b|robotics|edtech|fintech/, 4],
  CONSTRUCTION: [/civil|\bm&e\b|mechanical|electrical|construction|\bsite\b|building|architectur|interior|fit-?out|renovation|\bbms\b|\bacmv\b|drain|sewer|marine|facade|structural|hydraulic|plumbing|road|traffic|piling|hdb|\bhvac\b/, 4],
  ENGINEERING: [/manufactur|process|production|\bplant\b|automation|precision|semiconductor|aerospace|chemical|\bnpi\b/, 4],
  MARKETING_COMMS: [/marketing|brand|creative|advertis|\bevent\b|\bmice\b|exhibition|visual display|communications/, 4],
  FINANCE_ACCT: [/\bfinanc|costing|accounting|\bwip\b|treasury|\baudit\b/, 3],
};

function score(title, txt){
  const out={}; for(const dom of Object.keys(JD_SIGNALS)) out[dom]=0;
  for(const [dom, sigs] of Object.entries(JD_SIGNALS)) for(const [re,w] of sigs){ const m=txt.match(re); if(m) out[dom]+=w*m.length; }
  const t=(title||"").toLowerCase();
  for(const [dom,[re,w]] of Object.entries(TITLE_SIGNALS)) if(re.test(t)) out[dom]=(out[dom]||0)+w;
  return out;
}
const FLOOR=4, MARGIN=1.5;
function decide(s){ const so=Object.entries(s).sort((a,b)=>b[1]-a[1]); const [d1,s1]=so[0],[,s2]=so[1]||["",0]; return (s1>=FLOOR&&(s2===0||s1>=MARGIN*s2))?d1:null; }

let eligible=0, reclassified=0, unchanged=0, leftAmbiguous=0;
const changeLog={};
for(let i=0;i<jobs.length;i++){
  const j=jobs[i];
  if(!PM_TITLE.test(j.title||"")) continue;
  eligible++;
  const domain = decide(score(j.title, strip(j.description)));
  if(!domain){ leftAmbiguous++; continue; }            // honest: no confident signal -> leave as-is
  if(domain === classified[i].family){ unchanged++; continue; }
  // override
  const from = classified[i].family;
  changeLog[from+" -> "+domain] = (changeLog[from+" -> "+domain]||0)+1;
  classified[i] = { ...classified[i], family: domain, method: "jd_density", matched: "PM-reclassify" };
  reclassified++;
}

writeFileSync("./classified.json", JSON.stringify(classified, null, 2), "utf8");

console.log("=== PM reclassify (post-pass) complete ===");
console.log("PM-eligible titles:", eligible);
console.log("  Reclassified (overridden):", reclassified);
console.log("  Already correct (unchanged):", unchanged);
console.log("  Left ambiguous (kept title-based):", leftAmbiguous);
console.log("\nChange distribution:");
for(const [k,v] of Object.entries(changeLog).sort((a,b)=>b[1]-a[1])) console.log("  " + k + ": " + v);
console.log("\nclassified.json updated. Next: node migrate.mjs");
