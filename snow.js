(function () {
  "use strict";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var layer = document.createElement("div");
  layer.className = "snow";
  layer.setAttribute("aria-hidden", "true");
  var count = window.innerWidth < 700 ? 18 : 28;
  for (var i = 0; i < count; i++) {
    var flake = document.createElement("span");
    flake.style.left = (Math.random() * 100).toFixed(2) + "%";
    flake.style.animationDuration = (8 + Math.random() * 10).toFixed(2) + "s";
    flake.style.animationDelay = (-Math.random() * 12).toFixed(2) + "s";
    flake.style.opacity = (0.35 + Math.random() * 0.5).toFixed(2);
    flake.style.width = flake.style.height = (3 + Math.random() * 4).toFixed(1) + "px";
    layer.appendChild(flake);
  }
  document.body.appendChild(layer);
})();
