#!/usr/bin/env node
/** Industry picker checks (Josh, Dec 23, 2026).
 *
 *  The signup wizard's industry picker carries Tier 1 of the
 *  locked taxonomy (gigconductor-rnd/industries-taxonomy.md):
 *  20 categories / 116 subcategories, exactly as curated. This
 *  script parses the taxonomy file and the wizard page and
 *  proves they agree — plus the picker's required behaviors:
 *   - a "Search Your Industry" field filtering the tree live
 *     (a matching subcategory surfaces its parent category);
 *   - the exact empty-state line on an empty search:
 *     "Don't See Your Industry? Let Us Know — We're Always
 *     Adding More, And We'd Love To Help You Out."
 *   - Tier 2 (the 31 long-tail entries) is NOT in the picker —
 *     it is added as customers ask, via that same line;
 *   - the pick rides the signup payload (industry.category /
 *     industry.subcategory) and the console stores it in named
 *     signups columns and shows it in the Sales detail.
 *
 *  Usage: node tools/verify-industry-picker.mjs
 *  Exit 0 when every check passes, 1 otherwise. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = process.env.HOME;
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
}

// --- The taxonomy source of truth. ---
const md = fs.readFileSync(
  path.join(home, "workspace/gigconductor-rnd/industries-taxonomy.md"),
  "utf8",
);
const t1Text = md.split("# TIER 2")[0];
const t2Text = md.split("# TIER 2")[1] ?? "";
const t1 = [];
let cur = null;
for (const line of t1Text.split("\n")) {
  const h = /^## (.+)$/.exec(line);
  if (h) {
    cur = { name: h[1].trim(), subs: [] };
    t1.push(cur);
    continue;
  }
  const b = /^- (.+)$/.exec(line);
  if (b && cur) cur.subs.push(b[1].trim());
}
const t2 = [...t2Text.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());
check(
  "taxonomy file: Tier 1 is 20 categories / 116 subcategories",
  t1.length === 20 && t1.reduce((n, c) => n + c.subs.length, 0) === 116,
  `cats=${t1.length} subs=${t1.reduce((n, c) => n + c.subs.length, 0)}`,
);
check("taxonomy file: Tier 2 long tail is 31 entries", t2.length === 31, `n=${t2.length}`);

// --- The wizard's embedded picker data must match exactly. ---
const html = fs.readFileSync(path.join(siteRoot, "signup/index.html"), "utf8");
const m = /var INDUSTRIES = (\[[\s\S]*?\]);/.exec(html);
check("wizard embeds the INDUSTRIES tree", !!m);
let picker = [];
try {
  picker = m ? JSON.parse(m[1]) : [];
} catch {
  picker = [];
}
check(
  "picker tree == taxonomy Tier 1 (same categories, same subcategories, same order)",
  JSON.stringify(picker.map((c) => ({ name: c.name, subs: c.subs }))) ===
    JSON.stringify(t1),
);
const edu = picker.find((c) => c.name === "Education & Lessons");
check(
  "Education & Lessons carries the Dec 23 split (Instrument Lessons + Singing & Vocal Lessons, no Music Lessons)",
  !!edu &&
    edu.subs.includes("Instrument Lessons (in-home instructors)") &&
    edu.subs.includes("Singing & Vocal Lessons") &&
    !edu.subs.some((x) => x.includes("Music Lessons")),
);
const pickerSubs = new Set(picker.flatMap((c) => c.subs));
check(
  "no Tier 2 long-tail entry leaks into the picker",
  t2.every((x) => !pickerSubs.has(x)),
);

// --- Picker behaviors (static wiring). ---
check(
  "search field: 'Search Your Industry' placeholder, live input filtering",
  html.includes('search.placeholder = "Search Your Industry"') &&
    html.includes('search.addEventListener("input", renderList)'),
);
check(
  "filter: a subcategory match surfaces its parent category (category header rendered for any matching sub)",
  html.includes("catHit || sub.toLowerCase().indexOf(q) >= 0") &&
    html.includes('h.textContent = cat.name'),
);
const EMPTY =
  "Don’t See Your Industry? Let Us Know — We’re Always Adding More, And We’d Love To Help You Out.";
check(
  "empty state: the exact standing fallback line renders when a search matches nothing",
  html.includes("INDUSTRY_EMPTY_LINE") &&
    html.includes("empty.textContent = INDUSTRY_EMPTY_LINE") &&
    html.replace(/\\u2019/g, "’").replace(/\\u2014/g, "—").includes(EMPTY),
);
check(
  "the superseded wording ('Message Us — We Can Still Help.') is gone from the picker",
  !html.includes("We Can Still Help"),
);
check(
  "Step 1 carries the industry field; the pick is stored as category + subcategory answers",
  html.includes('{ key: "industry", label: "Your industry", type: "industry" }') &&
    html.includes("state.answers.industryCategory = cat.name") &&
    html.includes("state.answers.industrySubcategory = sub"),
);
check(
  "the pick rides the signup payload (industry.category / industry.subcategory)",
  html.includes(
    'industry: { category: a.industryCategory || "", subcategory: a.industrySubcategory || "" }',
  ),
);

// --- Console storage. ---
const consoleJs = fs.readFileSync(
  path.join(home, "workspace/gigconductor-platform-admin/server.js"),
  "utf8",
);
check(
  "console: signups gains industry_category / industry_subcategory (DDL + guarded ALTER for older DBs)",
  consoleJs.includes("industry_category TEXT NOT NULL DEFAULT ''") &&
    consoleJs.includes("industry_subcategory TEXT NOT NULL DEFAULT ''") &&
    consoleJs.includes('scols2.includes("industry_category")'),
);
check(
  "console: the signup INSERT stores the pick and the Sales detail shows it",
  consoleJs.includes("industry_category, industry_subcategory") &&
    consoleJs.includes("industryCategory,") &&
    consoleJs.includes('ans("Industry"'),
);

const bad = results.filter((r) => !r.ok);
console.log(
  bad.length
    ? `\n${bad.length} FAILURES (${results.length} checks)`
    : `\nALL ${results.length} CHECKS PASSED`,
);
process.exit(bad.length ? 1 : 0);
