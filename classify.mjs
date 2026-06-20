// ===== RULES (21 families, specificity-ordered, first-match-wins) =====
// Edits applied: payroll->HR, treasury->FINANCE_ACCT, internal audit->RISK_COMPLIANCE,
// PERSONAL_CARE family added, WSH->RISK_COMPLIANCE.
const RULES = [
  // ===== C-SUITE OVERRIDE (highest priority â€” a CFO is a CFO even at an F&B group) =====
  ["chief finance officer", "GENERAL_MGMT", "high"],
  ["chief financial officer", "GENERAL_MGMT", "high"],
  ["chief executive officer", "GENERAL_MGMT", "high"],
  ["chief operating officer", "GENERAL_MGMT", "high"],
  ["chief technology officer", "GENERAL_MGMT", "high"],
  ["chief marketing officer", "GENERAL_MGMT", "high"],
  // ===== COMMISSIONING OVERRIDE (these are M&E/construction engineers, not F&B "commis") =====
  ["testing and commissioning", "CONSTRUCTION", "high"],
  ["testing & commissioning", "CONSTRUCTION", "high"],
  ["commissioning engineer", "CONSTRUCTION", "high"],
  ["commissioning manager", "CONSTRUCTION", "high"],
  ["t&c engineer", "CONSTRUCTION", "high"],

  // ===== FIX RULES (highest priority â€” catch known leaks first) =====
  // FIX 1: "sales [profession]" = a SALES role, not the profession.
  ["sales interior", "SALES_BD", "high"],
  ["interior design sales", "SALES_BD", "high"],
  ["sales id", "SALES_BD", "high"],
  ["sales designer", "SALES_BD", "high"],
  ["design sales", "SALES_BD", "high"],
  ["sales architect", "SALES_BD", "high"],
  ["technical sales", "SALES_BD", "high"],
  // FIX 2: Coordinators are NOT general management â€” classify by title.
  ["site coordinator", "CONSTRUCTION", "high"],
  ["project coordinator", "ADMIN", "medium"],
  ["sales coordinator", "SALES_BD", "high"],
  ["admin coordinator", "ADMIN", "high"],
  ["administrative coordinator", "ADMIN", "high"],
  ["marketing coordinator", "MARKETING_COMMS", "high"],
  ["logistics coordinator", "OPS_SUPPLY", "high"],
  ["hr coordinator", "HR", "high"],
  ["coordinator", "ADMIN", "medium"],

  // TECH (qualified)
  ["software engineer","TECH","high"],["software developer","TECH","high"],["full stack","TECH","high"],["full-stack","TECH","high"],
  ["backend","TECH","high"],["frontend","TECH","high"],["front-end","TECH","high"],["devops","TECH","high"],["site reliability","TECH","high"],
  ["cloud engineer","TECH","high"],["cloud specialist","TECH","high"],["cloud architect","TECH","high"],["solution architect","TECH","high"],
  ["solutions architect","TECH","high"],["enterprise architect","TECH","high"],["system engineer","TECH","high"],["systems engineer","TECH","high"],
  ["network engineer","TECH","high"],["it support","TECH","high"],["it executive","TECH","high"],["it manager","TECH","high"],
  ["it infrastructure","TECH","high"],["infrastructure specialist","TECH","high"],["systems analyst","TECH","high"],["system analyst","TECH","high"],
  ["business systems analyst","TECH","high"],["it business analyst","TECH","high"],["application developer","TECH","high"],["application support","TECH","high"],
  ["web developer","TECH","high"],["mobile developer","TECH","high"],["qa engineer","TECH","medium"],["test engineer","TECH","medium"],
  ["sap consultant","TECH","high"],["sap functional","TECH","high"],["sap s/4","TECH","high"],["salesforce","TECH","high"],
  ["database administrator","TECH","high"],["dba","TECH","medium"],
  ["cyber security","TECH","high"],["cybersecurity","TECH","high"],["security architect","TECH","high"],["security engineer","TECH","high"],
  ["soc analyst","TECH","high"],["penetration test","TECH","high"],
  // DATA
  ["data scientist","DATA_ANALYTICS","high"],["data science","DATA_ANALYTICS","high"],["data engineer","DATA_ANALYTICS","high"],
  ["data analyst","DATA_ANALYTICS","high"],["data analytics","DATA_ANALYTICS","high"],["business intelligence","DATA_ANALYTICS","high"],
  ["bi analyst","DATA_ANALYTICS","high"],["bi developer","DATA_ANALYTICS","high"],["machine learning","DATA_ANALYTICS","high"],
  ["ml engineer","DATA_ANALYTICS","high"],["ai engineer","DATA_ANALYTICS","high"],["ai developer","DATA_ANALYTICS","high"],
  ["data visualisation","DATA_ANALYTICS","high"],["data visualization","DATA_ANALYTICS","high"],["analytics","DATA_ANALYTICS","medium"],
  // BANKING_FS
  ["relationship manager","BANKING_FS","high"],["private banking","BANKING_FS","high"],["wealth management","BANKING_FS","high"],
  ["investment banking","BANKING_FS","high"],["equity research","BANKING_FS","high"],["fund accounting","BANKING_FS","high"],
  ["credit analyst","BANKING_FS","high"],["banking operations","BANKING_FS","high"],["bank operations","BANKING_FS","high"],
  ["financial advisor","BANKING_FS","medium"],["financial adviser","BANKING_FS","medium"],["financial advisory","BANKING_FS","medium"],["loan","BANKING_FS","medium"],
  // RISK_COMPLIANCE (incl internal audit + WSH)
  ["internal audit","RISK_COMPLIANCE","high"],
  ["compliance officer","RISK_COMPLIANCE","high"],["compliance executive","RISK_COMPLIANCE","high"],["compliance analyst","RISK_COMPLIANCE","high"],
  ["compliance manager","RISK_COMPLIANCE","high"],["risk analyst","RISK_COMPLIANCE","high"],["risk manager","RISK_COMPLIANCE","high"],
  ["aml","RISK_COMPLIANCE","high"],["anti-money laundering","RISK_COMPLIANCE","high"],["kyc","RISK_COMPLIANCE","high"],
  ["internal control","RISK_COMPLIANCE","medium"],["regulatory","RISK_COMPLIANCE","medium"],
  ["safety officer","RISK_COMPLIANCE","medium"],["wsh","RISK_COMPLIANCE","medium"],["health and safety","RISK_COMPLIANCE","medium"],["health & safety","RISK_COMPLIANCE","medium"],
  // FINANCE_ACCT (incl treasury, external audit)
  ["financial analyst","FINANCE_ACCT","high"],["finance analyst","FINANCE_ACCT","high"],["finance manager","FINANCE_ACCT","high"],
  ["finance executive","FINANCE_ACCT","high"],["finance business partner","FINANCE_ACCT","high"],["financial controller","FINANCE_ACCT","high"],
  ["fp&a","FINANCE_ACCT","high"],["accounts executive","FINANCE_ACCT","high"],["accounts assistant","FINANCE_ACCT","high"],
  ["accounts officer","FINANCE_ACCT","high"],["accounts payable","FINANCE_ACCT","high"],["accounts receivable","FINANCE_ACCT","high"],
  ["accountant","FINANCE_ACCT","high"],["auditor","FINANCE_ACCT","high"],["audit","FINANCE_ACCT","medium"],["treasury","FINANCE_ACCT","medium"],
  ["tax ","FINANCE_ACCT","medium"],["bookkeep","FINANCE_ACCT","high"],["billing","FINANCE_ACCT","medium"],
  // LEGAL
  ["legal counsel","LEGAL","high"],["lawyer","LEGAL","high"],["solicitor","LEGAL","high"],["paralegal","LEGAL","high"],
  ["legal executive","LEGAL","high"],["legal associate","LEGAL","high"],["legal manager","LEGAL","high"],["conveyancing","LEGAL","high"],
  // HR (incl payroll)
  ["human resource","HR","high"],["talent acquisition","HR","high"],["recruitment consultant","HR","high"],["recruiter","HR","high"],
  ["hr business partner","HR","high"],["hr executive","HR","high"],["hr manager","HR","high"],["hr officer","HR","high"],["hr assistant","HR","high"],
  ["compensation","HR","high"],["total rewards","HR","high"],["rewards manager","HR","high"],["rewards specialist","HR","high"],["rewards analyst","HR","high"],["rewards partner","HR","high"],["remuneration","HR","medium"],["learning and development","HR","high"],
  ["organisational development","HR","high"],["people partner","HR","high"],["payroll","HR","high"],["hr ","HR","medium"],
  // MARKETING
  ["digital marketing","MARKETING_COMMS","high"],["marketing manager","MARKETING_COMMS","high"],["marketing executive","MARKETING_COMMS","high"],
  ["marketing associate","MARKETING_COMMS","high"],["marketing communications","MARKETING_COMMS","high"],["brand manager","MARKETING_COMMS","high"],
  ["brand executive","MARKETING_COMMS","high"],["public relations","MARKETING_COMMS","high"],["corporate communications","MARKETING_COMMS","high"],
  ["social media","MARKETING_COMMS","high"],["content marketing","MARKETING_COMMS","high"],["content creator","MARKETING_COMMS","medium"],
  ["seo","MARKETING_COMMS","high"],["event manager","MARKETING_COMMS","medium"],["events executive","MARKETING_COMMS","medium"],
  ["event planner","MARKETING_COMMS","medium"],["exhibition","MARKETING_COMMS","medium"],
  // SALES_BD (incl insurance sales)
  ["business development","SALES_BD","high"],["sales engineer","SALES_BD","high"],["sales manager","SALES_BD","high"],
  ["sales executive","SALES_BD","high"],["sales representative","SALES_BD","high"],["sales associate","SALES_BD","medium"],
  ["sales consultant","SALES_BD","medium"],["account manager","SALES_BD","high"],["account executive","SALES_BD","high"],
  ["key account","SALES_BD","high"],["technical sales","SALES_BD","high"],["pre-sales","SALES_BD","high"],["presales","SALES_BD","high"],
  ["insurance agent","SALES_BD","medium"],["insurance sales","SALES_BD","high"],["insurance","SALES_BD","low"],
  // CONSTRUCTION
  ["quantity surveyor","CONSTRUCTION","high"],["site engineer","CONSTRUCTION","high"],["site supervisor","CONSTRUCTION","high"],
  ["site manager","CONSTRUCTION","high"],["construction manager","CONSTRUCTION","high"],["construction","CONSTRUCTION","high"],
  ["civil engineer","CONSTRUCTION","high"],["structural engineer","CONSTRUCTION","high"],["m&e engineer","CONSTRUCTION","high"],
  ["m&e coordinator","CONSTRUCTION","high"],["bim ","CONSTRUCTION","high"],["bim modeller","CONSTRUCTION","high"],["architectural","CONSTRUCTION","high"],
  ["draughtsman","CONSTRUCTION","high"],["draughtsperson","CONSTRUCTION","high"],["resident technical officer","CONSTRUCTION","high"],
  ["architect","CONSTRUCTION","medium"],["surveyor","CONSTRUCTION","medium"],["carpenter","CONSTRUCTION","high"],["builder","CONSTRUCTION","medium"],
  // ENGINEERING
  ["mechanical engineer","ENGINEERING","high"],["electrical engineer","ENGINEERING","high"],["electronics engineer","ENGINEERING","high"],
  ["process engineer","ENGINEERING","high"],["manufacturing engineer","ENGINEERING","high"],["automation engineer","ENGINEERING","high"],
  ["semiconductor engineer","ENGINEERING","high"],["semi-conductor engineer","ENGINEERING","high"],["quality engineer","ENGINEERING","high"],
  ["quality assurance","ENGINEERING","medium"],["quality control","ENGINEERING","medium"],["maintenance engineer","ENGINEERING","high"],
  ["design engineer","ENGINEERING","high"],["r&d","ENGINEERING","medium"],["laboratory technician","ENGINEERING","medium"],["lab technician","ENGINEERING","medium"],
  // HEALTHCARE (clinical only)
  ["staff nurse","HEALTHCARE","high"],["registered nurse","HEALTHCARE","high"],["enrolled nurse","HEALTHCARE","high"],["nurse","HEALTHCARE","high"],
  ["physiotherapist","HEALTHCARE","high"],["occupational therapist","HEALTHCARE","high"],["healthcare assistant","HEALTHCARE","high"],
  ["therapy assistant","HEALTHCARE","high"],["dental assistant","HEALTHCARE","high"],["dental surgery assistant","HEALTHCARE","high"],
  ["clinic assistant","HEALTHCARE","high"],["pharmacist","HEALTHCARE","high"],["pharmacy","HEALTHCARE","medium"],["radiographer","HEALTHCARE","high"],
  ["medical technologist","HEALTHCARE","high"],["patient service","HEALTHCARE","medium"],
  // PERSONAL_CARE (NEW)
  ["massage therapist","PERSONAL_CARE","high"],["spa therapist","PERSONAL_CARE","high"],["beautician","PERSONAL_CARE","high"],
  ["beauty consultant","PERSONAL_CARE","high"],["beauty therapist","PERSONAL_CARE","high"],["hair stylist","PERSONAL_CARE","high"],
  ["hairdresser","PERSONAL_CARE","high"],["nail technician","PERSONAL_CARE","high"],["nail artist","PERSONAL_CARE","high"],
  ["aesthetician","PERSONAL_CARE","high"],["wellness","PERSONAL_CARE","medium"],
  // FNB
  ["sous chef","FNB_HOSPITALITY","high"],["chef de partie","FNB_HOSPITALITY","high"],["commis","FNB_HOSPITALITY","high"],["chef","FNB_HOSPITALITY","high"],
  ["cook","FNB_HOSPITALITY","high"],["kitchen","FNB_HOSPITALITY","high"],["barista","FNB_HOSPITALITY","high"],["waiter","FNB_HOSPITALITY","high"],
  ["waitress","FNB_HOSPITALITY","high"],["service crew","FNB_HOSPITALITY","high"],["restaurant manager","FNB_HOSPITALITY","high"],["restaurant","FNB_HOSPITALITY","medium"],
  ["f&b","FNB_HOSPITALITY","high"],["food and beverage","FNB_HOSPITALITY","high"],["baker","FNB_HOSPITALITY","high"],["bartender","FNB_HOSPITALITY","high"],
  ["hotel","FNB_HOSPITALITY","medium"],["banquet","FNB_HOSPITALITY","high"],["housekeeping","FNB_HOSPITALITY","medium"],
  // EDUCATION
  ["preschool teacher","EDUCATION","high"],["preschool educator","EDUCATION","high"],["teacher","EDUCATION","high"],["tutor","EDUCATION","high"],
  ["lecturer","EDUCATION","high"],["educator","EDUCATION","high"],["trainer","EDUCATION","medium"],["instructor","EDUCATION","medium"],
  ["curriculum","EDUCATION","high"],["childcare","EDUCATION","medium"],["early childhood","EDUCATION","high"],["student care","EDUCATION","high"],
  // CREATIVE
  ["interior designer","CREATIVE_DESIGN","high"],["graphic designer","CREATIVE_DESIGN","high"],["ux designer","CREATIVE_DESIGN","high"],
  ["ui designer","CREATIVE_DESIGN","high"],["ux/ui","CREATIVE_DESIGN","high"],["product designer","CREATIVE_DESIGN","medium"],
  ["visual designer","CREATIVE_DESIGN","high"],["video editor","CREATIVE_DESIGN","high"],["videographer","CREATIVE_DESIGN","high"],
  ["photographer","CREATIVE_DESIGN","high"],["copywriter","CREATIVE_DESIGN","high"],["creative","CREATIVE_DESIGN","low"],
  // OPS_SUPPLY
  ["supply chain","OPS_SUPPLY","high"],["logistics","OPS_SUPPLY","high"],["warehouse","OPS_SUPPLY","high"],["procurement","OPS_SUPPLY","high"],
  ["purchasing","OPS_SUPPLY","high"],["storekeeper","OPS_SUPPLY","high"],["store assistant","OPS_SUPPLY","medium"],["shipping","OPS_SUPPLY","high"],
  ["freight","OPS_SUPPLY","high"],["forwarding","OPS_SUPPLY","high"],["lorry driver","OPS_SUPPLY","high"],["truck driver","OPS_SUPPLY","high"],
  ["van driver","OPS_SUPPLY","high"],["delivery driver","OPS_SUPPLY","high"],["driver","OPS_SUPPLY","medium"],["dispatch","OPS_SUPPLY","medium"],
  ["production planner","OPS_SUPPLY","high"],["inventory","OPS_SUPPLY","medium"],
  // FRONTLINE (incl physical security)
  ["customer service","FRONTLINE_RETAIL","high"],["customer experience","FRONTLINE_RETAIL","high"],["call centre","FRONTLINE_RETAIL","high"],
  ["call center","FRONTLINE_RETAIL","high"],["contact centre","FRONTLINE_RETAIL","high"],["retail","FRONTLINE_RETAIL","medium"],
  ["shop assistant","FRONTLINE_RETAIL","high"],["sales assistant","FRONTLINE_RETAIL","medium"],["retail sales","FRONTLINE_RETAIL","high"],
  ["store manager","FRONTLINE_RETAIL","medium"],["cashier","FRONTLINE_RETAIL","high"],["receptionist","FRONTLINE_RETAIL","high"],
  ["front desk","FRONTLINE_RETAIL","high"],["telemarketer","FRONTLINE_RETAIL","high"],["security officer","FRONTLINE_RETAIL","medium"],["security guard","FRONTLINE_RETAIL","high"],
  // ADMIN
  ["administrative assistant","ADMIN","high"],["admin assistant","ADMIN","high"],["admin executive","ADMIN","high"],["admin officer","ADMIN","high"],
  ["administrator","ADMIN","medium"],["secretary","ADMIN","high"],["personal assistant","ADMIN","high"],["executive assistant","ADMIN","high"],
  ["data entry","ADMIN","high"],["office clerk","ADMIN","high"],["clerk","ADMIN","medium"],
  // GENERAL_MGMT
  ["chief executive","GENERAL_MGMT","high"],["chief operating","GENERAL_MGMT","high"],["chief financial","GENERAL_MGMT","high"],
  ["managing director","GENERAL_MGMT","high"],["general manager","GENERAL_MGMT","high"],["country manager","GENERAL_MGMT","high"],
  ["company director","GENERAL_MGMT","medium"],["ceo","GENERAL_MGMT","high"],["coo","GENERAL_MGMT","high"],["cfo","GENERAL_MGMT","high"],
  // PROFESSIONAL_SVCS
  ["social worker","PROFESSIONAL_SVCS","high"],["social work","PROFESSIONAL_SVCS","high"],["counsellor","PROFESSIONAL_SVCS","high"],
  ["case worker","PROFESSIONAL_SVCS","high"],["research fellow","PROFESSIONAL_SVCS","high"],["research officer","PROFESSIONAL_SVCS","high"],
  ["research associate","PROFESSIONAL_SVCS","medium"],["research assistant","PROFESSIONAL_SVCS","medium"],["scientist","PROFESSIONAL_SVCS","low"],
  // ===== ROUND 2 ADDITIONS =====
  // MANUFACTURING (NEW family #22 â€” shop-floor, distinct from degreed engineering)
  ["cnc machinist","MANUFACTURING","high"],["cnc","MANUFACTURING","high"],["machinist","MANUFACTURING","high"],
  ["machine operator","MANUFACTURING","high"],["production operator","MANUFACTURING","high"],["production supervisor","MANUFACTURING","high"],
  ["production technician","MANUFACTURING","high"],["welder","MANUFACTURING","high"],["welding","MANUFACTURING","high"],
  ["crane operator","MANUFACTURING","high"],["forklift","MANUFACTURING","high"],["assembler","MANUFACTURING","high"],
  ["fabrication","MANUFACTURING","high"],["press operator","MANUFACTURING","high"],["machine technician","MANUFACTURING","medium"],
  // HEALTHCARE additions
  ["speech therapist","HEALTHCARE","high"],["tcm physician","HEALTHCARE","high"],["physician","HEALTHCARE","high"],
  ["clinic attendant","HEALTHCARE","high"],["hospital attendant","HEALTHCARE","high"],["care attendant","HEALTHCARE","medium"],
  ["clinical","HEALTHCARE","medium"],["therapist","HEALTHCARE","medium"],
  // PERSONAL_CARE additions
  ["foot reflexologist","PERSONAL_CARE","high"],["reflexologist","PERSONAL_CARE","high"],["salon manager","PERSONAL_CARE","high"],
  ["hair salon","PERSONAL_CARE","high"],["salon","PERSONAL_CARE","medium"],
  // FRONTLINE protective services
  ["auxiliary police","FRONTLINE_RETAIL","high"],["police officer","FRONTLINE_RETAIL","high"],
  ["investigation officer","FRONTLINE_RETAIL","medium"],["security supervisor","FRONTLINE_RETAIL","medium"],
  // PROFESSIONAL_SVCS social/community
  ["youth worker","PROFESSIONAL_SVCS","high"],["community worker","PROFESSIONAL_SVCS","high"],
  ["community development","PROFESSIONAL_SVCS","medium"],["care officer","PROFESSIONAL_SVCS","low"],
  // CONSTRUCTION drafter variant
  ["drafter","CONSTRUCTION","high"],
  // FNB dishwasher
  ["dishwasher","FNB_HOSPITALITY","high"],
  // OPS cleaning
  ["cleaner","OPS_SUPPLY","high"],["cleaning","OPS_SUPPLY","medium"],
  // SALES_BD disguised-sales brand/engagement cluster (your call)
  ["brand ambassador","SALES_BD","high"],["brand engagement","SALES_BD","high"],["brand representative","SALES_BD","high"],
  ["campaign representative","SALES_BD","high"],["engagement executive","SALES_BD","medium"],["engagement associate","SALES_BD","medium"],
  ["client engagement","SALES_BD","medium"],["ambassador","SALES_BD","medium"],
  // CREATIVE performing artiste
  ["performing artiste","CREATIVE_DESIGN","high"],["artiste","CREATIVE_DESIGN","medium"],
  // BANKING_FS clear cases (bare "investment" stays low to avoid real-estate)
  ["investment analyst","BANKING_FS","high"],["investment banking","BANKING_FS","high"],["trader","BANKING_FS","medium"],["dealer","BANKING_FS","medium"],["investment","BANKING_FS","low"],
  // EDUCATION qualified principal
  ["preschool principal","EDUCATION","high"],["school principal","EDUCATION","high"],["school","EDUCATION","medium"],

  // TIER 5 generic/ambiguous (low)
  ["marketing","MARKETING_COMMS","low"],["sales","SALES_BD","low"],["engineer","ENGINEERING","low"],["engineering","ENGINEERING","low"],
  ["finance","FINANCE_ACCT","low"],["financial","FINANCE_ACCT","low"],["technician","ENGINEERING","low"],["operations","OPS_SUPPLY","low"],
  ["project manager","PROJECT_AMBIGUOUS","low"],["project engineer","PROJECT_AMBIGUOUS","low"],["business analyst","PROJECT_AMBIGUOUS","low"],
  ["consultant","PROJECT_AMBIGUOUS","low"],["manager","PROJECT_AMBIGUOUS","low"],["executive","PROJECT_AMBIGUOUS","low"],
];

const SSOC_FAMILY = {"41101": "ADMIN", "33492": "ADMIN", "33491": "ADMIN", "41201": "ADMIN", "12112": "ADMIN", "21494": "CONSTRUCTION", "13230": "CONSTRUCTION", "21422": "CONSTRUCTION", "31183": "CONSTRUCTION", "71000": "CONSTRUCTION", "21421": "CONSTRUCTION", "31124": "CONSTRUCTION", "21610": "CONSTRUCTION", "71151": "CONSTRUCTION", "34321": "CREATIVE_DESIGN", "21661": "CREATIVE_DESIGN", "21222": "DATA_ANALYTICS", "21212": "DATA_ANALYTICS", "36100": "EDUCATION", "36910": "EDUCATION", "36201": "EDUCATION", "23500": "EDUCATION", "23400": "EDUCATION", "34221": "EDUCATION", "23611": "EDUCATION", "21441": "ENGINEERING", "21511": "ENGINEERING", "12230": "ENGINEERING", "21414": "ENGINEERING", "31601": "ENGINEERING", "31711": "ENGINEERING", "13291": "ENGINEERING", "21415": "ENGINEERING", "12191": "ENGINEERING", "31175": "ENGINEERING", "21523": "ENGINEERING", "13210": "ENGINEERING", "21413": "ENGINEERING", "21521": "ENGINEERING", "13292": "ENGINEERING", "21411": "ENGINEERING", "32572": "ENGINEERING", "31111": "ENGINEERING", "43112": "FINANCE_ACCT", "33131": "FINANCE_ACCT", "24213": "FINANCE_ACCT", "12111": "FINANCE_ACCT", "24111": "FINANCE_ACCT", "24121": "FINANCE_ACCT", "24132": "RISK_COMPLIANCE", "24131": "FINANCE_ACCT", "43115": "FINANCE_ACCT", "24112": "FINANCE_ACCT", "13461": "FINANCE_ACCT", "34341": "FNB_HOSPITALITY", "51312": "FNB_HOSPITALITY", "51311": "FNB_HOSPITALITY", "14121": "FNB_HOSPITALITY", "94101": "FNB_HOSPITALITY", "51201": "FNB_HOSPITALITY", "51202": "FNB_HOSPITALITY", "51322": "FNB_HOSPITALITY", "14123": "FNB_HOSPITALITY", "75121": "FNB_HOSPITALITY", "42245": "FRONTLINE_RETAIL", "52421": "FRONTLINE_RETAIL", "52202": "FRONTLINE_RETAIL", "51421": "FRONTLINE_RETAIL", "42243": "FRONTLINE_RETAIL", "42242": "FRONTLINE_RETAIL", "42241": "FRONTLINE_RETAIL", "14201": "FRONTLINE_RETAIL", "51411": "FRONTLINE_RETAIL", "54144": "FRONTLINE_RETAIL", "52440": "FRONTLINE_RETAIL", "52422": "FRONTLINE_RETAIL", "12241": "FRONTLINE_RETAIL", "33211": "SALES_BD", "11203": null, "11150": null, "11202": null, "11201": null, "22200": "HEALTHCARE", "53201": "HEALTHCARE", "32551": "HEALTHCARE", "22640": "HEALTHCARE", "53203": "HEALTHCARE", "96253": "HEALTHCARE", "22680": "HEALTHCARE", "32200": "HEALTHCARE", "53113": "HEALTHCARE", "24233": "HR", "24231": "HR", "24232": "HR", "24240": "HR", "26112": "LEGAL", "12222": "MARKETING_COMMS", "24320": "MARKETING_COMMS", "24314": "MARKETING_COMMS", "33320": "MARKETING_COMMS", "14391": "MARKETING_COMMS", "24313": "MARKETING_COMMS", "75000": "OPS_SUPPLY", "83321": "OPS_SUPPLY", "93334": "OPS_SUPPLY", "33461": "OPS_SUPPLY", "43231": "OPS_SUPPLY", "91131": "OPS_SUPPLY", "13241": "OPS_SUPPLY", "43212": "OPS_SUPPLY", "83223": "OPS_SUPPLY", "43116": "OPS_SUPPLY", "13242": "OPS_SUPPLY", "83211": "OPS_SUPPLY", "83222": "OPS_SUPPLY", "83322": "OPS_SUPPLY", "31594": "OPS_SUPPLY", "43121": "OPS_SUPPLY", "26351": "PROFESSIONAL_SVCS", "34122": "PROFESSIONAL_SVCS", "24291": "PROFESSIONAL_SVCS", "12211": "SALES_BD", "12212": "SALES_BD", "33221": "SALES_BD", "24331": "SALES_BD", "24212": "SALES_BD", "33225": "SALES_BD", "33222": "SALES_BD", "33232": "SALES_BD", "33224": "SALES_BD", "52201": "SALES_BD", "25121": "TECH", "21522": "TECH", "25111": "TECH", "13302": "TECH", "25232": "TECH", "35123": "TECH", "13304": "TECH", "25112": "TECH", "25245": "TECH", "25231": "TECH", "25113": "TECH", "25140": "TECH", "33499": null, "21499": null, "12199": null, "33229": null, "25190": null, "43129": null, "35219": null};

import { readFileSync, writeFileSync } from "node:fs";
const jobs = JSON.parse(readFileSync("./jobs.json","utf8"));

function clean(t){
  return (t||"").toLowerCase()
    .replace(/#[a-z0-9]+/g," ").replace(/\$[\d,.\sk-]+/g," ")
    .replace(/[^a-z0-9\s/&+-]/g," ").replace(/\s+/g," ").trim();
}

function classify(job){
  const t = clean(job.title);
  let ruleHit = null;
  for (const [pat, fam, conf] of RULES){
    let matched = false;
    // Short alphabetic abbreviations (<=4 chars, letters only) must match as WHOLE WORDS,
    // so "coo" doesn't match "cooling"/"coordination". Longer patterns use substring.
    // Word-boundary match for: short abbreviations (<=4 chars) AND known prefix-risky words
    // (e.g. "commis" must not match "commissioning", "cook" must not match... etc.)
    const WORDBOUND_RISKY = new Set(["commis","cook","chef","bim","seo","aml","kyc","dba","rto","hr","ceo","coo","cfo","cto","it manager"]);
    if (/^[a-z]{1,4}$/.test(pat) || WORDBOUND_RISKY.has(pat)){
      const re = new RegExp("(^|[^a-z])" + pat + "([^a-z]|$)");
      matched = re.test(t);
    } else {
      matched = t.includes(pat);
    }
    if (matched){ ruleHit = {fam, conf, pat}; break; }
  }
  // Decide final family.
  if (ruleHit && ruleHit.fam !== "PROJECT_AMBIGUOUS" && ruleHit.conf !== "low"){
    return { family: ruleHit.fam, confidence: ruleHit.conf, method: "title", matched: ruleHit.pat };
  }
  // Low-conf, ambiguous, or no hit -> try SSOC tiebreak.
  const ssocFam = SSOC_FAMILY[job.ssoc_code];
  if (ssocFam){
    return { family: ssocFam, confidence: "medium", method: "ssoc_tiebreak", matched: job.ssoc_code };
  }
  // If we had a low-conf title hit but no SSOC, take the low-conf title guess.
  if (ruleHit && ruleHit.fam !== "PROJECT_AMBIGUOUS"){
    return { family: ruleHit.fam, confidence: "low", method: "title_lowconf", matched: ruleHit.pat };
  }
  return { family: "UNCATEGORISED", confidence: "none", method: "none", matched: null };
}

const results = jobs.map(j => ({ ...classify(j), title: j.title, ssoc: j.ssoc_code }));

// Report
const total = results.length;
const byFam = {}, byConf = {}, byMethod = {};
for (const r of results){
  byFam[r.family] = (byFam[r.family]||0)+1;
  byConf[r.confidence] = (byConf[r.confidence]||0)+1;
  byMethod[r.method] = (byMethod[r.method]||0)+1;
}
const pct = n => ((n/total)*100).toFixed(1)+"%";

console.log("="*0);
console.log("CLASSIFICATION REPORT  â€”", total, "jobs");
console.log("=".repeat(60));
console.log("\nBY FAMILY:");
for (const [f,c] of Object.entries(byFam).sort((a,b)=>b[1]-a[1])) console.log("  "+f.padEnd(20), String(c).padStart(6), pct(c));
console.log("\nBY CONFIDENCE:");
for (const [f,c] of Object.entries(byConf).sort((a,b)=>b[1]-a[1])) console.log("  "+f.padEnd(20), String(c).padStart(6), pct(c));
console.log("\nBY METHOD:");
for (const [f,c] of Object.entries(byMethod).sort((a,b)=>b[1]-a[1])) console.log("  "+f.padEnd(20), String(c).padStart(6), pct(c));

const uncat = results.filter(r=>r.family==="UNCATEGORISED");
console.log("\n",uncat.length,"UNCATEGORISED ("+pct(uncat.length)+"). Sample titles:");
for (const r of uncat.slice(0,25)) console.log("   -", r.title);

writeFileSync("classified.json", JSON.stringify(results,null,2),"utf8");
console.log("\nSaved classified.json");


