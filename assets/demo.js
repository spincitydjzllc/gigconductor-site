/* GigConductor — homepage demo video overlay (Josh, Dec 21, 2026).
   The homepage stays one screen, no scroll: the demo opens in a
   modal player over the page and the video only loads on open. */
(function () {
  var openBtn = document.querySelector("[data-demo-open]");
  var overlay = document.getElementById("demoOverlay");
  if (!openBtn || !overlay) return;
  var closeBtn = overlay.querySelector("[data-demo-close]");
  var video = document.getElementById("demoVideo");
  var lastFocus = null;

  function show() {
    lastFocus = document.activeElement;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    if (video) {
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
    }
    if (closeBtn) closeBtn.focus();
  }

  function hide() {
    overlay.hidden = true;
    document.body.style.overflow = "";
    if (video) video.pause();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  openBtn.addEventListener("click", show);
  if (closeBtn) closeBtn.addEventListener("click", hide);
  overlay.addEventListener("click", function (e) {
    if (e.target === overlay) hide();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !overlay.hidden) hide();
  });
})();
