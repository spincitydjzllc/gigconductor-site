#!/usr/bin/env node
/** Turnstile checks (Josh, Dec 27, 2026).
 *
 *  The signup wizard's human check is env-gated end to end:
 *  it exists ONLY while the console's tiers feed hands over a
 *  site key (which the console does only while it enforces).
 *  This script proves both halves:
 *   - static pins on the shipped page: the widget box, the
 *     explicit-render loader, the execute-at-submit gate, and
 *     the payload field that exists only while the check is on;
 *   - jsdom drives of the real page script (jsdom borrowed
 *     from ~/workspace/signup-wiz-test, the standing harness):
 *       A. site key present → the widget renders with that key,
 *          execute() runs at submit, its token rides the
 *          signup payload;
 *       B. no site key → no widget, no Cloudflare script, and
 *          the payload carries NO turnstileToken (byte-for-byte
 *          the manual-lane payload);
 *       C. site key present but the script blocked → submit
 *          refuses with the couldn't-load line and no signup
 *          request is ever made.
 *
 *  Usage: node tools/verify-turnstile.mjs
 *  Exit 0 when every check passes, 1 otherwise. */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const siteRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = process.env.HOME;
const html = fs.readFileSync(path.join(siteRoot, "signup/index.html"), "utf8");
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
}

// --- Static pins ---------------------------------------------------
check("widget box lives on the step screen", html.includes('id="turnstile-box"'));
check(
  "loader pulls the explicit-render api.js",
  html.includes("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"),
);
check("site key is read from the tiers feed", html.includes("data.turnstileSiteKey || null"));
check("challenge executes at submit time", html.includes('execution: "execute"') && html.includes("turnstile.execute"));
check(
  "payload gains the token only while the check is on",
  /if \(state\.turnstileSiteKey\) \{\s*\n\s*payload\.turnstileToken/.test(html),
);
check("a spent token resets for the retry", html.includes("turnstile.reset"));

// --- jsdom drives ----------------------------------------------------
const req = createRequire(path.join(home, "workspace/signup-wiz-test/package.json"));
const { JSDOM } = req("jsdom");
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

function drive({ tiersData, turnstileStub }) {
  let captured = null;
  let signupCalls = 0;
  const dom = new JSDOM(html, {
    url: "https://gigconductor.com/signup",
    runScripts: "dangerously",
    beforeParse(window) {
      if (turnstileStub) window.turnstile = turnstileStub;
      window.fetch = (url, opts) => {
        const u = String(url);
        if (u.includes("/api/public/tiers")) {
          return Promise.resolve({ status: 200, json: () => Promise.resolve(tiersData) });
        }
        if (u.includes("/api/public/signup")) {
          signupCalls++;
          captured = JSON.parse(opts.body);
          return Promise.resolve({ status: 201, json: () => Promise.resolve({ ok: true }) });
        }
        return Promise.reject(new Error("unexpected fetch: " + u));
      };
    },
  });
  return { dom, captured: () => captured, signupCalls: () => signupCalls };
}

async function walkToSubmit(document) {
  const setVal = (id, v) => { document.getElementById(id).value = v; };
  await tick();
  document.getElementById("plan-continue").click();
  await tick();
  setVal("f-bizName", "Turnstile Test Co");
  setVal("f-yourName", "Test Person");
  setVal("f-contactEmail", "test@example.com");
  document.getElementById("step-next").click();
  await tick();
  setVal("f-ownerName", "Test Owner");
  setVal("f-ownerEmail", "owner@example.com");
  setVal("f-ownerPhone", "(215) 555-0134");
  document.getElementById("step-next").click();
  await tick();
  for (let i = 0; i < 4; i++) {
    document.getElementById("step-next").click();
    await tick();
  }
}

const TIERS = [
  { key: "standard", name: "Standard", price: 149, tagline: "One business, run completely.", features: ["Everything"] },
];

// A. Site key present.
{
  const renderCalls = [];
  let executeCalls = 0;
  const stub = {
    render(sel, opts) { renderCalls.push({ sel, opts }); return 7; },
    execute(id) {
      executeCalls++;
      const { opts } = renderCalls[0];
      opts.callback("tok-abc-123");
    },
    reset() {},
  };
  const { dom, captured } = drive({
    tiersData: { tiers: TIERS, selfServe: false, turnstileSiteKey: "test-site-key" },
    turnstileStub: stub,
  });
  await walkToSubmit(dom.window.document);
  check("A: widget rendered once, into the box, with the feed's site key",
    renderCalls.length === 1 && renderCalls[0].sel === "#turnstile-box" && renderCalls[0].opts.sitekey === "test-site-key");
  check("A: the challenge executed at submit", executeCalls === 1);
  check("A: the token rides the signup payload", captured()?.turnstileToken === "tok-abc-123");
  check("A: done screen shown", dom.window.document.getElementById("screen-done").classList.contains("active"));
  dom.window.close();
}

// B. No site key — the standing behavior.
{
  const { dom, captured } = drive({
    tiersData: { tiers: TIERS, selfServe: false, turnstileSiteKey: null },
    turnstileStub: null,
  });
  await walkToSubmit(dom.window.document);
  check("B: no Cloudflare script is ever loaded",
    dom.window.document.querySelectorAll('script[src*="challenges.cloudflare.com"]').length === 0);
  check("B: payload carries NO turnstileToken", captured() && !("turnstileToken" in captured()));
  check("B: done screen shown", dom.window.document.getElementById("screen-done").classList.contains("active"));
  dom.window.close();
}

// C. Site key present, script blocked — fail closed, no request.
{
  const { dom, signupCalls } = drive({
    tiersData: { tiers: TIERS, selfServe: false, turnstileSiteKey: "test-site-key" },
    turnstileStub: null,
  });
  await walkToSubmit(dom.window.document);
  const err = dom.window.document.getElementById("step-err").textContent;
  check("C: submit refuses with the couldn't-load line", err.includes("couldn't load"), err);
  check("C: no signup request was made", signupCalls() === 0);
  dom.window.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
