// Inserts the standard InsightFlow script tag using values from site-config.js.
(function () {
  if (!window.IF_KEY || !window.IF_API) return;
  var s = document.createElement("script");
  s.async = true;
  s.src = window.IF_API + "/tracker.js";
  s.setAttribute("data-project-id", window.IF_KEY);
  s.setAttribute("data-api-host", window.IF_API);
  document.head.appendChild(s);
})();
