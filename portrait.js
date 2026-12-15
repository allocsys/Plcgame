// Hero portraits: small inline SVG busts, one per class, no image files. Browser: globalThis.Portrait. Node: module.exports.
(function () {
  "use strict";
  const SKIN = "#e0b894", BG = "#1d1a22";
  // Class details: hair/hood colour, outfit colour and a few extra shapes.
  const LOOK = {
    warrior: { hair: "#5a3d26", cloth: "#7a2f2f", extra: '<path d="M22 14h20v6a10 10 0 0 1-20 0z" fill="#8d9199"/><rect x="30" y="8" width="4" height="12" fill="#8d9199"/>' },
    scout:   { hair: "#2f5a3a", cloth: "#3f6b45", extra: '<path d="M18 30c0-14 28-14 28 0l-4 2c0-9-20-9-20 0z" fill="#2f5a3a"/>' },
    sage:    { hair: "#cfcfd6", cloth: "#4b4a8a", extra: '<path d="M24 40q8 14 16 0z" fill="#cfcfd6"/><circle cx="32" cy="12" r="3" fill="#e8b04a"/>' },
    bard:    { hair: "#8a3b2e", cloth: "#8a6d2e", extra: '<path d="M20 22q12-18 24 0z" fill="#6b2a6b"/><path d="M40 12q8-6 10 0z" fill="#e8b04a"/>' }
  };
  const ids = () => Object.keys(LOOK);
  // Returns an SVG string. Unknown classes fall back to the warrior look.
  function svg(cls) {
    const id = LOOK[cls] ? cls : "warrior", l = LOOK[id];
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="' + id + ' portrait" data-cls="' + id + '">' +
      '<rect width="64" height="64" rx="10" fill="' + BG + '"/>' +
      '<path d="M8 64c2-16 14-20 24-20s22 4 24 20z" fill="' + l.cloth + '"/>' +
      '<rect x="27" y="38" width="10" height="8" fill="' + SKIN + '"/>' +
      '<ellipse cx="32" cy="28" rx="12" ry="14" fill="' + SKIN + '"/>' +
      '<path d="M20 26c0-12 24-12 24 0c-4-5-20-5-24 0z" fill="' + l.hair + '"/>' +
      '<circle cx="27" cy="29" r="1.6" fill="#1a1414"/><circle cx="37" cy="29" r="1.6" fill="#1a1414"/>' +
      '<path d="M28 36q4 2 8 0" stroke="#7a4a3a" stroke-width="1.5" fill="none" stroke-linecap="round"/>' +
      l.extra + '</svg>';
  }
  const api = { ids, svg };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Portrait = api;
})();
