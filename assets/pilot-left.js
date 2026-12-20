/* Pilot scarcity — the REAL count, read from the console's
   public tiers API (the same number the signup page shows).
   Renders into every [data-pilot-left] element on the page:
   a full line ("Only 17 Left"), or inline when the element
   carries data-pilot-inline (" · Only 17 Left"). If the API
   can't be reached the elements stay hidden — no number at
   all beats a fake one. When Pilot is no longer on the menu
   (the cap is taken, or the offer is switched off), the
   elements say so instead, and any [data-pilot-cta] button is
   reworded so nobody is sent to claim a closed offer. */
(function () {
  var els = document.querySelectorAll("[data-pilot-left]");
  if (!els.length) return;
  fetch("https://admin.gigconductor.com/api/public/tiers")
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      var tiers = (data && data.tiers) || [];
      var pilot = null;
      for (var i = 0; i < tiers.length; i++) {
        if (tiers[i].key === "pilot") pilot = tiers[i];
      }
      els.forEach(function (el) {
        var inline = el.hasAttribute("data-pilot-inline");
        if (pilot && typeof pilot.pilotRemaining === "number") {
          el.textContent =
            (inline ? " · Only " : "Only ") + pilot.pilotRemaining + " Left";
          el.hidden = false;
        } else if (!pilot) {
          el.textContent = inline ? " · Pilot closed" : "Pilot has closed";
          el.hidden = false;
          document
            .querySelectorAll("[data-pilot-cta]")
            .forEach(function (cta) {
              cta.textContent = "Pilot closed — join Standard or Deluxe";
            });
        }
      });
    })
    .catch(function () {
      /* Stay hidden — no number beats a fake one. */
    });
})();
