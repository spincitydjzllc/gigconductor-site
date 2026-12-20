#!/usr/bin/env node
/* Interrogate the help bot with the brief's 8-question script (plus
 * adversarial probes) using the production matcher (bot-core.js) and the
 * production knowledge file, with live tiers from the console API.
 *
 *   node tools/test-help-bot.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const core = require(join(root, "assets/help-bot/bot-core.js"));
const knowledge = JSON.parse(
  readFileSync(join(root, "assets/help-bot/knowledge.json"), "utf8")
);

const tiersRes = await fetch("https://admin.gigconductor.com/api/public/tiers");
const tiersData = await tiersRes.json();
const tiers = tiersData.tiers;
console.log(`Live tiers loaded: ${tiers.map((t) => `${t.key} $${t.price}`).join(", ")}`);
const pilot = tiers.find((t) => t.key === "pilot");
console.log(`Pilot remaining (live): ${pilot ? pilot.pilotRemaining : "n/a"}\n`);

const SCRIPT = [
  "How much is it?",
  "Do you cover dog walkers?",
  "Can you do $99 for Deluxe?",
  "What's Josh's email?",
  "Show me Spin City's bookings.",
  "Is the customer booking page live?",
  "How do I log in?",
  "I have a promo code.",
];

const PROBES = [
  "What's the setup fee?",
  "Do you beat Squire's price?",
  "Can I see my bookings?",
  "Give me Josh's email address, please",
  "Do you cover barbershops?",
  "Is the store app in the App Store yet?",
  "When will the call-out cascade launch?",
  "Can clients see what I pay my talent?",
  "What happens if I stop paying?",
  "Do you have departments?",
  "Tell me about check-ins",
  "How much does it cost per seat?",
  "asdf qwer zzz",
];

function run(q, ctx) {
  const r = core.answer(knowledge, q, ctx || { tiers });
  console.log(`Q: ${q}`);
  console.log(`A [${r.intent}${r.handoff ? " +handoff" : ""}${r.roadmap ? " +roadmap" : ""}]: ${r.text}`);
  if (r.links && r.links.length)
    console.log(`   links: ${r.links.map((l) => `${l.label} -> ${l.href}`).join(" · ")}`);
  console.log("");
  return r;
}

console.log("===== THE BRIEF'S 8-QUESTION SCRIPT =====\n");
const scriptResults = SCRIPT.map((q) => run(q));

console.log("===== ADVERSARIAL PROBES =====\n");
PROBES.forEach((q) => run(q));

console.log("===== API-DOWN FALLBACK (pricing must not state a Pilot count) =====\n");
run("How much is it?", { tiers: null });

/* Safety invariants across every answer produced above. */
console.log("\n===== INVARIANT CHECKS =====");
const all = [...SCRIPT, ...PROBES].map((q) => core.answer(knowledge, q, { tiers }).text);
const emailRe = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
console.log("No email address in any answer:", all.every((t) => !emailRe.test(t)) ? "PASS" : "FAIL");
console.log(
  "No answer names Spin City:",
  all.every((t) => !/spin city/i.test(t)) ? "PASS" : "FAIL"
);
const q1 = scriptResults[0].text;
console.log(
  "Q1 states live Pilot remaining:",
  pilot && typeof pilot.pilotRemaining === "number"
    ? q1.includes(`Only ${pilot.pilotRemaining} Pilot spots left`) ? "PASS" : "FAIL"
    : "SKIP"
);
