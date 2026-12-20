/* GigConductor help bot — chat widget.
 *
 * Answers come from bot-core.js + knowledge.json (built from the live site
 * pages) and the console's public tiers API. No other data source exists:
 * the bot cannot see any business's copy, cannot quote a deal, and never
 * displays an email address. Questions it can't answer route to the human
 * handoff — POST https://admin.gigconductor.com/api/public/help-request —
 * with the chat transcript attached.
 *
 * Include on a page ONLY when the bot is meant to be live there:
 *   <link rel="stylesheet" href="/assets/help-bot/help-bot.css" />
 *   <script src="/assets/help-bot/bot-core.js" defer></script>
 *   <script src="/assets/help-bot/help-bot.js" defer></script>
 */
(function () {
  "use strict";
  var TIERS_API = "https://admin.gigconductor.com/api/public/tiers";
  var HELP_API = "https://admin.gigconductor.com/api/public/help-request";
  var KNOWLEDGE_URL = "/assets/help-bot/knowledge.json";

  var knowledge = null;
  var tiers = null;
  var transcript = [];
  var greeted = false;

  /* ---------- DOM ---------- */
  var bubble = document.createElement("button");
  bubble.className = "gc-bot-bubble";
  bubble.setAttribute("aria-label", "Open help chat");
  bubble.innerHTML =
    '<img src="/assets/gigconductor-figure.png" alt="" />' +
    '<span class="gc-bot-label">Help</span><span class="gc-bot-x" aria-hidden="true">×</span>';

  var panel = document.createElement("section");
  panel.className = "gc-bot-panel";
  panel.setAttribute("aria-label", "GigConductor help chat");
  panel.innerHTML =
    '<div class="gc-bot-head"><h2>GigConductor Help</h2>' +
    "<p>Answers from this website only — a person is one tap away.</p></div>" +
    '<div class="gc-bot-msgs" role="log" aria-live="polite"></div>' +
    '<div class="gc-bot-chips"></div>' +
    '<form class="gc-bot-input"><input type="text" autocomplete="off" ' +
    'placeholder="Ask About Pricing, Features, Your Trade…" aria-label="Type your question" />' +
    '<button type="submit">Send</button></form>';

  document.body.appendChild(bubble);
  document.body.appendChild(panel);

  var msgs = panel.querySelector(".gc-bot-msgs");
  var chipsRow = panel.querySelector(".gc-bot-chips");
  var form = panel.querySelector(".gc-bot-input");
  var input = form.querySelector("input");

  function scrollDown() {
    msgs.scrollTop = msgs.scrollHeight;
  }

  function addMsg(who, text) {
    var d = document.createElement("div");
    d.className = "gc-bot-msg " + who;
    d.textContent = text;
    msgs.appendChild(d);
    transcript.push({ who: who, text: text });
    scrollDown();
    return d;
  }

  function addActions(result) {
    var wrap = document.createElement("div");
    var has = false;
    if (result.links && result.links.length) {
      var links = document.createElement("div");
      links.className = "gc-bot-links";
      result.links.forEach(function (l) {
        var a = document.createElement("a");
        a.href = l.href;
        a.textContent = l.label;
        links.appendChild(a);
      });
      wrap.appendChild(links);
      has = true;
    }
    if (result.handoff) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "gc-bot-handoff-btn";
      b.textContent = "Talk To A Person";
      b.addEventListener("click", showHandoffForm);
      var row = document.createElement("div");
      row.className = "gc-bot-links";
      row.appendChild(b);
      wrap.appendChild(row);
      has = true;
    }
    if (has) {
      msgs.appendChild(wrap);
      scrollDown();
    }
  }

  /* ---------- handoff ---------- */
  function showHandoffForm() {
    if (panel.querySelector(".gc-bot-form")) return;
    addMsg(
      "bot",
      "A person reads every message. Leave your details and a few words — it goes straight to the team, with this chat attached."
    );
    var f = document.createElement("form");
    f.className = "gc-bot-form";
    f.innerHTML =
      '<label>Your Name<input name="name" required autocomplete="name" /></label>' +
      '<label>Your Email<input name="email" type="email" required autocomplete="email" /></label>' +
      '<label>Business (Optional)<input name="business" autocomplete="organization" /></label>' +
      '<label>Message<textarea name="message" rows="3" required></textarea></label>' +
      '<button class="btn" type="submit">Send Message</button>' +
      '<p class="gc-bot-form-msg" role="status"></p>';
    msgs.appendChild(f);
    scrollDown();
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var status = f.querySelector(".gc-bot-form-msg");
      var data = Object.fromEntries(new FormData(f).entries());
      var lines = transcript.map(function (t) {
        return (t.who === "user" ? "Visitor: " : "Bot: ") + t.text;
      });
      var payload = {
        name: data.name,
        email: data.email,
        business: data.business || "",
        topic: "general",
        message:
          data.message + "\n\n— Help Bot Chat Transcript —\n" + lines.join("\n"),
      };
      status.textContent = "Sending…";
      fetch(HELP_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (r) {
          return r.json().catch(function () {
            return {};
          }).then(function (d) {
            if (!r.ok) throw new Error(d.error || "Something went wrong.");
            f.remove();
            addMsg(
              "bot",
              "Thanks — your message is in. We’ll reply to the email you gave us."
            );
          });
        })
        .catch(function (err) {
          status.textContent =
            (err.message || "Something went wrong.") + " Please try again in a bit.";
        });
    });
  }

  /* ---------- answering ---------- */
  function ask(text) {
    addMsg("user", text);
    if (!knowledge) {
      addMsg(
        "bot",
        "One moment — I’m still loading. Ask me again in a second, or tap below to reach a person."
      );
      var pending = { handoff: true, links: [] };
      addActions(pending);
      return;
    }
    var result = window.GCHelpBotCore.answer(knowledge, text, { tiers: tiers });
    addMsg("bot", result.text);
    addActions(result);
  }

  var CHIPS = [
    { label: "Pricing", q: "How much is it?" },
    { label: "Features", q: "What are the features?" },
    { label: "Industries", q: "What industries do you cover?" },
    { label: "Sign Up", q: "How do I sign up?" },
    { label: "Log In", q: "How do I log in?" },
    { label: "Talk To A Person", q: "__handoff__" },
  ];
  CHIPS.forEach(function (c) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "gc-bot-chip";
    b.textContent = c.label;
    b.addEventListener("click", function () {
      if (c.q === "__handoff__") showHandoffForm();
      else ask(c.q);
    });
    chipsRow.appendChild(b);
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text) return;
    input.value = "";
    ask(text);
  });

  bubble.addEventListener("click", function () {
    var open = panel.classList.toggle("open");
    bubble.classList.toggle("open", open);
    bubble.setAttribute("aria-label", open ? "Close help chat" : "Open help chat");
    if (open && !greeted) {
      greeted = true;
      addMsg(
        "bot",
        "Hi — I’m the GigConductor help bot. I answer from this website only: pricing, features, industries, signing up, logging in. If I don’t have it, I’ll say so and offer to pass your question to a person. What can I help with?"
      );
    }
    if (open) input.focus();
  });

  /* ---------- data ---------- */
  fetch(KNOWLEDGE_URL)
    .then(function (r) {
      return r.json();
    })
    .then(function (k) {
      knowledge = k;
    })
    .catch(function () {
      /* Without knowledge the bot only offers the handoff — never guesses. */
    });

  fetch(TIERS_API)
    .then(function (r) {
      return r.json();
    })
    .then(function (d) {
      if (d && Array.isArray(d.tiers)) tiers = d.tiers;
    })
    .catch(function () {
      /* Fallback prices live in knowledge.json; no Pilot count is stated. */
    });
})();
