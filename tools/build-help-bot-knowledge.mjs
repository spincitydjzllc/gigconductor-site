#!/usr/bin/env node
/* Build the GigConductor help bot's knowledge file.
 *
 * Single source of truth: the LIVE site pages in this repo + the curated
 * answers in tools/help-bot-answers.json. This script extracts the feature
 * list, industry list, Many More line and roadmap items straight from the
 * rendered HTML of /features/ and /industries/, then merges them with the
 * curated intents/refusals. Re-run it whenever pricing copy, features or
 * industries change:
 *
 *   node tools/build-help-bot-knowledge.mjs
 *
 * Prices and the Pilot remaining count are NOT baked in — the widget reads
 * them live from https://admin.gigconductor.com/api/public/tiers at runtime
 * (same pattern as assets/pilot-left.js). The fallback tier prices in the
 * answers file are used only if that API is unreachable, and never with a
 * Pilot remaining count.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const decode = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&rsquo;/g, "’")
    .replace(/&lsquo;/g, "‘")
    .replace(/&ldquo;/g, "“")
    .replace(/&rdquo;/g, "”")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
const stripTags = (s) => decode(s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " "));

function doors(html) {
  const out = [];
  const re = /<a class="door[^"]*" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const body = m[2];
    const h3 = /<h3>([\s\S]*?)<\/h3>/.exec(body);
    const p = /<p>([\s\S]*?)<\/p>/.exec(body);
    if (h3) out.push({ name: stripTags(h3[1]), line: p ? stripTags(p[1]) : "", href: m[1] });
  }
  return out;
}

const featuresHtml = read("features/index.html");
const industriesHtml = read("industries/index.html");

const features = doors(featuresHtml);
if (features.length !== 8) {
  console.error(`Expected 8 feature cards on /features/, found ${features.length} — update the brief before shipping.`);
  process.exit(1);
}

const industryDoors = doors(industriesHtml);
const manyMore = industryDoors.find((d) => d.name === "Many More");
const industries = industryDoors.filter((d) => d.name !== "Many More");
if (industries.length !== 19 || !manyMore) {
  console.error(`Expected 19 industries + Many More, found ${industries.length} + ${manyMore ? 1 : 0}.`);
  process.exit(1);
}

/* Roadmap items: the bolded names inside the features page roadmap note. */
const roadmapBlock = /<div class="note roadmap">([\s\S]*?)<\/div>/.exec(featuresHtml);
const roadmap = [];
if (roadmapBlock) {
  const re = /<strong>([^<]+)<\/strong>/g;
  let m;
  while ((m = re.exec(roadmapBlock[1]))) {
    const item = decode(m[1]);
    if (item !== "On The Roadmap") roadmap.push(item);
  }
}

const curated = JSON.parse(read("tools/help-bot-answers.json"));

const knowledge = {
  generatedAt: new Date().toISOString(),
  source: "Built from the live pages of this repo (features/, industries/) + tools/help-bot-answers.json. Prices/Pilot count come from the console tiers API at runtime.",
  tagline: curated.meta.tagline,
  fallbackTiers: curated.meta.fallbackTiers,
  features,
  industries,
  manyMore: { name: manyMore.name, line: manyMore.line, href: manyMore.href },
  roadmap,
  refusals: curated.refusals,
  intents: curated.intents,
  tradeSynonyms: curated.tradeSynonyms,
};

const outPath = join(root, "assets/help-bot/knowledge.json");
writeFileSync(outPath, JSON.stringify(knowledge, null, 2) + "\n");
console.log(
  `Wrote ${outPath}: ${features.length} features, ${industries.length} industries, roadmap: ${roadmap.join(" · ")}`
);
