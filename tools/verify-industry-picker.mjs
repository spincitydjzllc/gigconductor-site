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
    html.includes('search.addEventListener("input", renderDropdowns)'),
);
check(
  "search: while a term is present, the Industry dropdown holds a flat A–Z list of matching subcategories, each naming its parent category alongside",
  html.includes("catHit || sub.toLowerCase().indexOf(q) >= 0") &&
    html.includes("addOption(subSel, hit.sub, hit.sub, hit.cat.name, false)") &&
    html.includes('opt.textContent = hit.sub + " \\u00b7 " + hit.cat.name'),
);
check(
  "true dropdowns (Dec 27, 2026 — Josh: the accordion was 'not a dropdown'): two native selects, Category then Industry, both sorted A–Z at render, Industry disabled until a category is chosen",
  html.includes('document.createElement("select")') &&
    html.includes('catSel.id = "f-industry-category"') &&
    html.includes('subSel.id = "f-industry-subcategory"') &&
    html.includes('catSel.setAttribute("aria-label", "Category")') &&
    html.includes('subSel.setAttribute("aria-label", "Industry")') &&
    html.includes("cat.subs.slice().sort(alphaCmp)") &&
    html.includes("a.localeCompare(b)") &&
    html.includes('addOption(subSel, "", "Industry — Pick A Category First", "", true)') &&
    html.includes("subSel.disabled = true") &&
    html.includes("subSel.disabled = false"),
);
check(
  "no floating panel (Dec 27, 2026 — Josh: the accordion panel sat 'out wack with the pill behind it'): the accordion and its absolute overlay are gone, the selects sit in normal flow at full field width, nothing is positioned over anything (the one allowed position:absolute is the logo input's .visually-hidden utility — clipped to 1px at opacity 0, it overlays nothing)",
  !html.includes(".ind-list") &&
    !html.includes("ind-cat-btn") &&
    (html.match(/position: absolute/g) || []).length === 1 &&
    html.includes(".visually-hidden {") &&
    html.includes('box.className = "ind-wrap"') &&
    html.includes("select {\n        width: 100%;"),
);
check(
  "logo upload is a branded button, not the raw file control (Dec 27, 2026 — Josh, from a photo: 'What's the choose file upload for'): the native input is visually hidden, an 'Upload Your Logo' button in the form's own style opens it, the picked file's name shows beside it with a Remove that clears to the same no-file state; the label, accept types, the 2 MB limit and the logoDataUrl payload are unchanged",
  html.includes('uploadBtn.textContent = "Upload Your Logo"') &&
    html.includes('input.className = "visually-hidden"') &&
    html.includes('removeBtn.textContent = "Remove"') &&
    html.includes('input.accept = "image/png,image/jpeg,image/webp,image/gif"') &&
    html.includes("file.size > 2 * 1024 * 1024") &&
    html.includes('logoDataUrl: state.logoDataUrl || ""'),
);
check(
  "wizard shell is top-anchored (Dec 27, 2026 — Josh: 'a lot of space unused up here… move the whole thing up some'): main starts content under the header instead of vertically centering it into a dead band",
  html.includes(
    "display: flex; flex-direction: column; justify-content: flex-start;",
  ) && !/main \{[^}]*justify-content: center/.test(html),
);
check(
  "horizontal fit guards (Dec 27, 2026): the shell can never scroll sideways — body overflow-x hidden, form controls capped at 100% width",
  html.includes("body { overflow-x: hidden; }") &&
    html.includes("img, input, select, textarea { max-width: 100%; }"),
);
const step1 = html.slice(
  html.indexOf('title: "Your Business"'),
  html.indexOf('title: "The Owner Login"'),
);
const fieldOrder = [
  "bizName",
  "bizAddress",
  "yourName",
  "contactEmail",
  "phone",
  "industry",
  "logo",
].map((k) => step1.indexOf(`key: "${k}"`));
check(
  "Step 1 field order: Business name, Business address, Your name, Contact email, Phone, Your industry, Logo (Dec 26, 2026)",
  fieldOrder.every((v, i) => v >= 0 && (i === 0 || v > fieldOrder[i - 1])),
  fieldOrder.join(","),
);
check(
  "Step 1: 'Your name' is required like Business name / Contact email; 'Phone' is optional with the setup helper line",
  html.includes('{ key: "yourName", label: "Your name", req: true, type: "text"') &&
    html.includes('{ key: "phone", label: "Phone", type: "tel"') &&
    html.includes('help: "So we can help you get set up"') &&
    html.includes('help.className = "fhelp"'),
);
check(
  "the Step 1 name + phone ride the signup payload as owner_name / phone",
  html.includes('owner_name: a.yourName || ""') &&
    html.includes('phone: a.phone || ""'),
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
const pickerBody = html.slice(
  html.indexOf("function buildIndustryPicker()"),
  html.indexOf("/* ---------- wizard ---------- */"),
);
check(
  "the dropdowns never re-render the step, so un-collected typing can never be lost to a pick (the Dec 26, 2026 banking fix, kept by construction)",
  !pickerBody.includes("renderStep(") &&
    pickerBody.includes("state.answers.industryCategory = catSel.value") &&
    pickerBody.includes('opt.getAttribute("data-category")'),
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

// --- Done-screen success copy (Dec 27, 2026): the copy keys off
// the routing the console's signup response carries. Door open
// (fresh self-serve signup) shows the confirmation copy; door
// closed / continuation / unknown keeps the by-hand text. ---
check(
  "done screen: the by-hand copy is the markup default (lede + stages + slogan, all keyed by id)",
  html.includes('id="done-lede"') &&
    html.includes("We set up every business by hand") &&
    html.includes('id="done-stages"') &&
    html.includes('id="done-slogan"') &&
    html.includes("Watch the email you gave us — a person replies, not a bot."),
);
check(
  "done screen: the door-open branch swaps in the confirmation copy and hides the by-hand stages + slogan",
  html.includes("out.data.selfServe === true && !out.data.continued") &&
    html.includes(
      "Check your email — a confirmation is on its way. Your copy is being built now; login instructions follow when it's ready.",
    ) &&
    html.includes('$("done-lede").textContent') &&
    html.includes('$("done-stages").hidden = true') &&
    html.includes('$("done-slogan").hidden = true'),
);
check(
  "done screen: the deal line still renders ahead of either copy branch",
  html.includes('d.textContent = "Your deal: " + state.dealMessage') &&
    html.indexOf('d.textContent = "Your deal: "') <
      html.indexOf("out.data.selfServe === true"),
);
check(
  "console: the signup response carries the routing and the confirmation machinery exists",
  consoleJs.includes("selfServe: true") &&
    consoleJs.includes("sendSignupConfirmationEmail") &&
    consoleJs.includes('"/confirm-email"') &&
    consoleJs.includes("email_verified_at"),
);

const bad = results.filter((r) => !r.ok);
console.log(
  bad.length
    ? `\n${bad.length} FAILURES (${results.length} checks)`
    : `\nALL ${results.length} CHECKS PASSED`,
);
process.exit(bad.length ? 1 : 0);
