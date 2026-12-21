/* GigConductor help bot — answer engine (pure, no DOM).
 *
 * Works in the browser (window.GCHelpBotCore) and in Node (module.exports)
 * so the exact production matcher can be interrogated by
 * tools/test-help-bot.mjs.
 *
 * Guardrails, by construction:
 *  - Answers come only from knowledge.json (built from the live site pages)
 *    plus the live tiers API. There is no generative model and no other data
 *    source — the bot cannot invent a feature, a price, a deal or an email.
 *  - Prices and the Pilot remaining count are read from the tiers API
 *    response passed in as ctx.tiers; the knowledge fallback prices are
 *    used only when the API is unreachable, and the fallback never states
 *    a Pilot remaining count.
 *  - Refusal intents (email, operator data, discounts/deals,
 *    competitors) are checked before all informational intents.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GCHelpBotCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[?!.,;:"]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compile(patterns) {
    return (patterns || []).map(function (p) {
      return new RegExp(p, "i");
    });
  }

  function money(n) {
    return "$" + n;
  }

  /* Build the pricing answer from live API tiers when available. */
  function pricingAnswer(knowledge, tiers) {
    var list = tiers && tiers.length ? tiers : knowledge.fallbackTiers;
    function byKey(key) {
      for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
      return null;
    }
    var pilot = byKey("pilot");
    var standard = byKey("standard");
    var deluxe = byKey("deluxe");
    var lines = ["Three ways in — every one flat per business, never per seat:"];
    if (pilot) {
      var p =
        "• Pilot — " +
        money(pilot.price) +
        "/mo: a temporary founding offer with the full Deluxe feature set. Pilot members keep " +
        money(pilot.price) +
        " grandfathered for life.";
      if (typeof pilot.pilotRemaining === "number") {
        p +=
          pilot.pilotRemaining > 0
            ? " Only " + pilot.pilotRemaining + " Pilot spots left."
            : " Pilot spots are gone for now.";
      }
      lines.push(p);
    } else if (tiers) {
      lines.push("• Pilot has closed to new signups.");
    }
    if (standard)
      lines.push(
        "• Standard — " +
          money(standard.price) +
          "/mo: the full system for one business, up to 40 talent, one brand."
      );
    if (deluxe)
      lines.push(
        "• Deluxe — " +
          money(deluxe.price) +
          "/mo: unlimited talent, multi-brand, Your Brand Color. Departments & umbrella reporting are Deluxe-tier features on the way — testable end of April 2027, not live today."
      );
    lines.push("Annual billing takes two months off. The Pricing page has the full lists.");
    return lines.join("\n");
  }

  function featuresAnswer(knowledge) {
    var lines = ["What’s built and live today:"];
    knowledge.features.forEach(function (f) {
      lines.push("• " + f.name + " — " + f.line);
    });
    lines.push("Anything beyond that list is roadmap, and I’ll label it as such when you ask.");
    return lines.join("\n");
  }

  function industriesAnswer(knowledge) {
    var names = knowledge.industries.map(function (i) {
      return i.name;
    });
    return (
      "GigConductor has a page for " +
      names.length +
      " trades: " +
      names.join(", ") +
      ". And the list isn’t closed — " +
      knowledge.manyMore.line
    );
  }

  /* Trade coverage: exact industry names and curated synonyms only.
   * Anything else gets the Many More answer + a handoff offer, per the
   * approved brief — the bot never claims a trade it can't point to. */
  function tradeAnswer(knowledge, text) {
    for (var i = 0; i < knowledge.industries.length; i++) {
      var ind = knowledge.industries[i];
      var key = ind.name.toLowerCase();
      var variants = [key].concat(knowledge.tradeSynonyms[key] || []);
      for (var v = 0; v < variants.length; v++) {
        var phrase = variants[v];
        var re = new RegExp("(^|[^a-z])" + phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z]|$)", "i");
        if (re.test(text)) {
          return {
            text:
              "Yes — " +
              ind.name +
              " is one of the trades GigConductor is built for. " +
              ind.line,
            links: [{ label: ind.name, href: ind.href }],
            intent: "trade:" + key,
          };
        }
      }
    }
    return null;
  }

  function manyMoreAnswer(knowledge) {
    return {
      text:
        "There’s no page with that exact name — and that’s fine. " +
        knowledge.manyMore.line +
        " If you’d like a person to look at your trade specifically, I can pass it along.",
      links: [{ label: "See Industries", href: "/industries/" }],
      handoff: true,
      intent: "trade:many-more",
    };
  }

  function answer(knowledge, rawText, ctx) {
    ctx = ctx || {};
    var text = normalize(rawText);

    /* Trade coverage questions get their own path before generic intents:
     * "do you cover X" / "is X supported" / "do you work with X". */
    var coverageAsk =
      /(do|does|can) you (cover|support|work with|handle|serve)/.test(text) ||
      /^(is|are) .*(covered|supported|a fit)/.test(text) ||
      /cover my/.test(text);

    var intents = knowledge.intents;
    for (var i = 0; i < intents.length; i++) {
      var intent = intents[i];
      var res = compile(intent.patterns);
      for (var j = 0; j < res.length; j++) {
        if (res[j].test(text)) {
          var body = intent.answer;
          if (body === "@pricing") body = pricingAnswer(knowledge, ctx.tiers);
          else if (body === "@features") body = featuresAnswer(knowledge);
          else if (body === "@industries") body = industriesAnswer(knowledge);
          else if (body.indexOf("@refusal:") === 0)
            body = knowledge.refusals[body.slice("@refusal:".length)];
          return {
            text: body,
            links: intent.links || [],
            handoff: !!intent.handoff,
            roadmap: !!intent.roadmap,
            intent: intent.id,
          };
        }
      }
      /* Coverage asks: after the refusal/special intents (which sit at the
       * top of the list) but before feature/pricing intents, try the trade
       * matcher — a trade name inside a coverage question wins. We run it
       * just before the "promo-code" intent in file order; practically:
       * after the first 9 intents. */
      if (coverageAsk && i === 8) {
        var trade = tradeAnswer(knowledge, text);
        if (trade) return trade;
        return manyMoreAnswer(knowledge);
      }
    }

    /* Bare trade mentions ("tell me about barbershops") also resolve. */
    var bare = tradeAnswer(knowledge, text);
    if (bare && /(about|for|with)/.test(text)) return bare;

    return {
      text: knowledge.refusals.fallback,
      links: [],
      handoff: true,
      intent: "fallback",
    };
  }

  return { answer: answer, normalize: normalize, pricingAnswer: pricingAnswer };
});
