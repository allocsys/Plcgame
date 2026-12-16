// Animals (plan.md R4.4): deer, boar, goats, crabs, snakes and the rest, young at their side,
// and which ones paint far (level of detail inside a viewport at follow zoom; near animals and
// zoomed-in views stay full). Repainted every frame, so same-colour shapes batch into one path.
import Iso from "./iso.js";
import { ell, ells, line, lines, poly, polys, pt, shade, up } from "./paint.js";

// Animals: deer, boar and goats stand on their tile (grazing, ears and tails), crabs scuttle sideways, a snake
// slithers in place, a turtle plods, a bird hops and flaps by its nest, a fish shoal is fins and ripples.
// far is the level-of-detail variant for an animal well away from the player and the middle of the screen at
// follow zoom (see animalFar): the same silhouette, colours, shadow and main motion, but the sub-two-pixel
// detail goes — spots, eyes, highlights, ear twitches, extra legs and coils, eggs, the young one's detail.
// Near animals, and every animal when zoomed in, keep the full painting.
export function drawAnimal(x, p, s, kind, t, far) {
  if (kind === "fish") {
    const leap = (t * .23 + (p.x % 5) * .17) % 1; // now and then one jumps clear of the water
    if (!far && leap < .16) {
      const k = leap / .16, jx = p.x + (k - .5) * 13 * s, jy = p.y - Math.sin(k * Math.PI) * 7 * s;
      ell(x, jx, jy, 3.4 * s, 1.7 * s, "#a8dcea");
      poly(x, [pt({ x: jx, y: jy }, s, -3.2, 0), pt({ x: jx, y: jy }, s, -5.6, -2), pt({ x: jx, y: jy }, s, -5.6, 2)], "#7ab8d4");
      ell(x, jx + 1.8 * s, jy - .4 * s, .45 * s, .45 * s, "#1d3442");
    }
    for (const [dx, dy] of far ? [[0, 0]] : [[-4, -1], [4, 2]]) {
      const ph = (t * .5 + (dx + 4) * .09) % 1;
      x.beginPath(); x.ellipse(p.x + dx * s, p.y + dy * s, (3 + ph * 5) * s, (1.2 + ph * 2) * s, 0, 0, Math.PI * 2);
      x.strokeStyle = "rgba(200,235,250," + (.55 * (1 - ph)).toFixed(3) + ")"; x.lineWidth = 1 * s; x.stroke();
      poly(x, [pt(p, s, dx - 3, dy), pt(p, s, dx + 2, dy - 2.4), pt(p, s, dx + 2, dy + 2)], "#a8dcea");
    }
    return;
  }
  if (kind === "crab") {
    const scuttle = Math.sin(t * 2.2 + p.x) * 2.4, snap = Math.sin(t * 6 + p.x) > .6 ? 1 : 0; // sideways, claws snapping
    ell(x, p.x + scuttle * s, p.y + 1.4 * s, 5 * s, 1.8 * s, "rgba(0,0,0,.28)");
    const legs = [];
    for (const side of [-1, 1]) for (let n = 0; n < (far ? 2 : 3); n++)
      legs.push([pt(p, s, scuttle + side * 3.4, -.6 + n * .9), pt(p, s, scuttle + side * (6 + n * .7), 1.8 + n * .5)]);
    lines(x, legs, "#a83e2a", 1.1 * s);
    if (!far) lines(x, [-1, 1].map(side => [pt(p, s, scuttle + side * 1.2, -3.2), pt(p, s, scuttle + side * 1.8, -5.4)]), "#a83e2a", .9 * s); // eye stalks
    ells(x, [-1, 1].map(side => [p.x + (scuttle + side * 5.6) * s, p.y - (3.4 + snap) * s, 2 * s, 1.6 * s]), "#c2543f"); // claws
    if (!far) {
      polys(x, [-1, 1].map(side => [pt(p, s, scuttle + side * 5.6, -4.6 - snap), pt(p, s, scuttle + side * 7.4, -5.8 - snap * 1.6), pt(p, s, scuttle + side * 6.4, -3.6 - snap)]), "#d96a4a");
      ells(x, [-1, 1].map(side => [p.x + (scuttle + side * 1.8) * s, p.y - 5.7 * s, .55 * s, .55 * s]), "#241a12");
    }
    ell(x, p.x + scuttle * s, p.y - 1.6 * s, 4.2 * s, 2.6 * s, "#c2543f");
    if (!far) ell(x, p.x + (scuttle - 1.2) * s, p.y - 2.6 * s, 2.2 * s, 1.2 * s, "#d96a4a");
    return;
  }
  if (kind === "snake") {
    const sway = Math.sin(t * 2.6 + p.x); // coils breathing, head swaying, tongue flicking
    ell(x, p.x, p.y + 1.6 * s, 6.4 * s, 2.2 * s, "rgba(0,0,0,.3)");
    for (let n = 0; n < (far ? 3 : 5); n++) {
      const cx = far ? -4.4 + n * 3.6 : -5 + n * 2.4, cy = -1 - Math.sin(n * 1.1 + t * 2.6 + p.x) * .9 - (!far && n === 4 ? 2.2 : 0);
      ell(x, p.x + cx * s, p.y + cy * s, 2.5 * s, 1.7 * s, n % 2 ? "#5a6e35" : "#6e8440");
      if (!far) ell(x, p.x + (cx - .6) * s, p.y + (cy - .7) * s, 1.1 * s, .6 * s, "rgba(220,225,170,.5)");
    }
    const hx = 6.4 + sway * .8, hy = -5.4 + Math.sin(t * 1.8 + p.x) * .7;
    ell(x, p.x + hx * s, p.y + hy * s, 2.1 * s, 1.5 * s, "#6e8440");
    if (!far) {
      ell(x, p.x + (hx + .7) * s, p.y + (hy - .4) * s, .4 * s, .45 * s, "#1d2412");
      if (Math.sin(t * 3.4 + p.x) > .55) { line(x, pt(p, s, hx + 1.8, hy + .4), pt(p, s, hx + 4, hy + .7), "#c94a5a", .8 * s); line(x, pt(p, s, hx + 4, hy + .7), pt(p, s, hx + 4.9, hy), "#c94a5a", .7 * s); line(x, pt(p, s, hx + 4, hy + .7), pt(p, s, hx + 4.9, hy + 1.4), "#c94a5a", .7 * s) }
    }
    return;
  }
  if (kind === "turtle") {
    const plod = Math.sin(t * .9 + p.x) * .5, bob = Math.sin(t * 1.7 + p.x) * .6; // slow legs, head bobbing
    ell(x, p.x, p.y + 1.6 * s, 6.6 * s, 2.4 * s, "rgba(0,0,0,.3)");
    ells(x, [[-4.6, .8], [3.8, .8], [-3.4, 2], [4.8, 2]].map(([dx, dy]) => [p.x + (dx + plod * (dx < 0 ? 1 : -1)) * s, p.y + dy * s, 1.7 * s, 1.1 * s]), "#7a8a5a");
    ell(x, p.x + 6.6 * s, p.y + (-2.6 + bob) * s, 1.9 * s, 1.5 * s, "#8a9a68"); // head
    if (!far) ell(x, p.x + 7.3 * s, p.y + (-3 + bob) * s, .38 * s, .42 * s, "#241a12");
    ell(x, p.x, p.y - 2.8 * s, 6.2 * s, 3.9 * s, "#5d7040"); // shell
    ell(x, p.x - .8 * s, p.y - 4 * s, 4.2 * s, 2.4 * s, "#6e8448");
    if (!far) {
      ells(x, [[-3, -3.4], [0, -4.6], [2.8, -3.2], [-1.4, -1.8], [1.6, -1.6]].map(([dx, dy]) => [p.x + dx * s, p.y + dy * s, 1.3 * s, .95 * s]), "rgba(52,66,34,.65)");
      poly(x, [pt(p, s, -6, -2.4), pt(p, s, -7.6, -1.2), pt(p, s, -5.6, -.6)], "#7a8a5a"); // tail
    }
    return;
  }
  if (kind === "bird") {
    const hop = Math.abs(Math.sin(t * 3 + p.x)) * 1.5, peck = Math.max(0, Math.sin(t * 1.4 + p.x)) * 1.6, flap = Math.sin(t * 9 + p.x) * 1.6;
    ell(x, p.x - 5.4 * s, p.y + 2.2 * s, 3.6 * s, 1.5 * s, "#8a6d46"); // the nest
    if (!far) {
      ell(x, p.x - 5.4 * s, p.y + 1.6 * s, 2.8 * s, 1.1 * s, "#a8844e");
      ells(x, [-6.4, -4.6].map(dx => [p.x + dx * s, p.y + 1.2 * s, .95 * s, 1.15 * s]), "#e8e2d0"); // eggs
    }
    ell(x, p.x + 1.6 * s, p.y + 1.6 * s, 3.4 * s, 1.4 * s, "rgba(0,0,0,.28)");
    lines(x, [[pt(p, s, 1, -1.6 - hop), pt(p, s, .6, 1.4)], [pt(p, s, 2.6, -1.6 - hop), pt(p, s, 3, 1.4)]], "#6b4a2e", .9 * s);
    poly(x, [pt(p, s, -2.4, -5.4 - hop), pt(p, s, -6.2, -7.6 - hop + flap * .4), pt(p, s, -2.8, -3.6 - hop)], "#4a6e8a"); // tail
    ell(x, p.x + 1.4 * s, p.y - (4.6 + hop) * s, 3.9 * s, 2.9 * s, "#5d84a3");
    if (!far) ell(x, p.x + 2.2 * s, p.y - (3.8 + hop) * s, 2.4 * s, 1.8 * s, "#d9e2e8"); // breast
    poly(x, [pt(p, s, -.6, -6.4 - hop), pt(p, s, -3.4, -8.6 - hop - flap), pt(p, s, 1.6, -4.6 - hop)], "#4a6e8a"); // wing
    const hx = 5 + peck * .8, hy = -7.4 - hop + peck;
    ell(x, p.x + hx * s, p.y + hy * s, 2 * s, 1.8 * s, "#5d84a3");
    poly(x, [pt(p, s, hx + 1.6, hy - .4), pt(p, s, hx + 4, hy + .5), pt(p, s, hx + 1.6, hy + .9)], "#e8a13a"); // beak
    if (!far) ell(x, p.x + (hx + .6) * s, p.y + (hy - .5) * s, .42 * s, .45 * s, "#1d2a36");
    return;
  }
  const goat = kind === "goat", deer = kind === "deer", body = deer ? "#b98555" : goat ? "#b8b0a2" : "#4a3b35", dark = deer ? "#9a6c42" : goat ? "#8f8676" : "#382b26";
  const graze = deer || goat ? Math.max(0, Math.sin(t * .7 + p.x)) * 2.2 : Math.sin(t * 1.3 + p.x) * .5;
  ell(x, p.x, p.y + 1.2 * s, 6.4 * s, 2.6 * s, "rgba(0,0,0,.3)");
  // Four legs near, a front and a back leg far (the pairs merge at follow zoom anyway).
  polys(x, (far ? [-3.4, 3.2] : [-4, -2.4, 2.6, 4.2]).map(dx => [pt(p, s, dx, -3.4), pt(p, s, dx + (far ? 1.9 : 1.3), -3.4), pt(p, s, dx + (far ? 1.5 : .9), 1.6), pt(p, s, dx - .2, 1.6)]), dark);
  ell(x, p.x, p.y - 4.8 * s, 6 * s, 3.7 * s, body);
  if (!far) {
    ell(x, p.x - 1.4 * s, p.y - 6 * s, 3.6 * s, 2 * s, shade(body, 1.12));
    if (deer) ells(x, [[-2.6, -5.6], [.4, -4.4], [-.8, -6.8]].map(([dx, dy]) => [p.x + dx * s, p.y + dy * s, .8 * s, .6 * s]), "rgba(240,225,195,.75)");
  }
  const hx = 6.2, hy = (deer ? -8.6 : goat ? -7.4 : -5.2) + graze;
  poly(x, [pt(p, s, 3.4, -6.4), pt(p, s, hx - 1, hy + 1.6), pt(p, s, hx + 1.4, hy + 2.4), pt(p, s, 4.6, -3.6)], body);
  ell(x, p.x + hx * s, p.y + hy * s, 2.5 * s, 2.1 * s, body);
  ell(x, p.x + (hx + 2) * s, p.y + (hy + .8) * s, 1.2 * s, .95 * s, dark);
  if (!far) ell(x, p.x + (hx + .6) * s, p.y + (hy - .5) * s, .42 * s, .5 * s, "#241a12");
  if (deer) {
    if (!far) { const twitch = Math.sin(t * 13 + p.x) > .93 ? 1.1 : 0; // an ear flicks at a fly
      poly(x, [pt(p, s, hx - 1.6, hy - 1.4), pt(p, s, hx - 2.6 - twitch, hy - 3), pt(p, s, hx - .4, hy - 2)], dark) }
    polys(x, [[pt(p, s, hx - .4, hy - 1.8), pt(p, s, hx - 1.4, hy - 6.4), pt(p, s, hx + .8, hy - 2)],
      [pt(p, s, hx + .8, hy - 1.8), pt(p, s, hx + 1.6, hy - 6), pt(p, s, hx + 1.9, hy - 1.8)]], "#e6d3ac"); // antlers
    const wag = Math.sin(t * 5.4 + p.x) * 1.3;
    poly(x, [pt(p, s, -5.8, -6.4), pt(p, s, -7.4 + wag, -4.4), pt(p, s, -5.2, -4)], "#e6d3ac");
  } else if (goat) {
    if (!far) { const twitch = Math.sin(t * 11 + p.x) > .93 ? 1 : 0;
      poly(x, [pt(p, s, hx - 1.8, hy - 1.2), pt(p, s, hx - 3 - twitch, hy - 2.2), pt(p, s, hx - .6, hy - 2)], dark) } // ear
    poly(x, [pt(p, s, hx - .8, hy - 1.8), pt(p, s, hx - 3.2, hy - 5.2), pt(p, s, hx - 1.2, hy - 5.8), pt(p, s, hx + .6, hy - 2.2)], "#e6dcc4"); // curved horns
    if (!far) {
      poly(x, [pt(p, s, hx + .8, hy - 1.8), pt(p, s, hx - .8, hy - 5.6), pt(p, s, hx + 1.2, hy - 5.4), pt(p, s, hx + 2, hy - 2)], "#d9cdb2");
      poly(x, [pt(p, s, hx + 1.2, hy + 2), pt(p, s, hx + 2.2, hy + 4.6), pt(p, s, hx + 2.8, hy + 1.8)], dark); // beard
    }
    const wag = Math.sin(t * 6.2 + p.x) * 1.1;
    poly(x, [pt(p, s, -5.8, -6.2), pt(p, s, -7 + wag, -8.2), pt(p, s, -4.8, -5.4)], dark); // tail up
  } else {
    if (!far) poly(x, [pt(p, s, hx - 1.8, hy - 1.2), pt(p, s, hx - 1, hy - 3.4), pt(p, s, hx + .2, hy - 1.4)], dark);
    poly(x, [pt(p, s, hx + 2.4, hy + .8), pt(p, s, hx + 4.2, hy - .8), pt(p, s, hx + 3, hy + 1.8)], "#eee6d2");
    polys(x, (far ? [0, 2] : [0, 1, 2, 3]).map(n => [pt(p, s, -3 + n * 2.2, -8), pt(p, s, -2 + n * 2.2, -9.6), pt(p, s, -1 + n * 2.2, -8)]), dark); // bristles
  }
}
// Some animals have a young one at their side: a fawn, piglet, kid, hatchling or chick, drawn smaller and plainer.
// far keeps the young one's silhouette and hop, dropping its spots, eye and horn nubs like the adult's detail.
export function drawYoung(x, p, s, kind, t, far) {
  const q = { x: p.x - 8.5 * s, y: p.y + 3.4 * s }, deer = kind === "deer", goat = kind === "goat";
  if (kind === "turtle") { // a hatchling, paddling after its mother
    const paddle = Math.sin(t * 4 + p.x) * .6;
    ell(x, q.x, q.y + .8 * s, 3.4 * s, 1.4 * s, "rgba(0,0,0,.28)");
    ells(x, [[-2.6, .4], [2.2, .4]].map(([dx, dy]) => [q.x + (dx + paddle) * s, q.y + dy * s, 1.1 * s, .8 * s]), "#8a9a68");
    ell(x, q.x + 3.8 * s, q.y - 1.4 * s, 1.2 * s, 1 * s, "#8a9a68");
    if (!far) ell(x, q.x + 4.2 * s, q.y - 1.7 * s, .3 * s, .32 * s, "#241a12");
    ell(x, q.x, q.y - 1.6 * s, 3.6 * s, 2.3 * s, "#6e8448");
    if (!far) ell(x, q.x - .4 * s, q.y - 2.3 * s, 2.4 * s, 1.4 * s, "#7d9452");
    return;
  }
  if (kind === "bird") { // a chick by the nest, hopping and cheeping
    const hop = Math.abs(Math.sin(t * 4.6 + p.x)) * 1.2, gape = Math.sin(t * 5.2 + p.x) > .4 ? .7 : 0;
    ell(x, q.x + 2 * s, q.y + .8 * s, 2.6 * s, 1.1 * s, "rgba(0,0,0,.28)");
    lines(x, [[pt(q, s, 1.6, -1.2 - hop), pt(q, s, 1.3, .8)], [pt(q, s, 2.8, -1.2 - hop), pt(q, s, 3.1, .8)]], "#6b4a2e", .8 * s);
    ell(x, q.x + 2 * s, q.y - (3 + hop) * s, 2.7 * s, 2.3 * s, "#a8bdd0");
    if (!far) ell(x, q.x + 2.6 * s, q.y - (2.4 + hop) * s, 1.7 * s, 1.3 * s, "#eef2f4");
    ell(x, q.x + 4.2 * s, q.y - (4.6 + hop) * s, 1.5 * s, 1.35 * s, "#a8bdd0");
    poly(x, [pt(q, s, 5.4, -5 - hop), pt(q, s, 7.2, -4.4 - hop - gape), pt(q, s, 5.4, -4 - hop)], "#e8a13a");
    if (!far) ell(x, q.x + 4.6 * s, q.y - (4.9 + hop) * s, .34 * s, .36 * s, "#1d2a36");
    return;
  }
  const body = deer ? "#c49a68" : goat ? "#c9c2b2" : "#5d4a42", hop = Math.abs(Math.sin(t * 3.4 + p.x)) * (deer || goat ? 1.6 : .7);
  ell(x, q.x, q.y + .8 * s, 4 * s, 1.7 * s, "rgba(0,0,0,.28)");
  polys(x, [-2.4, 1.8].map(dx => [pt(q, s, dx, -2.2 - hop), pt(q, s, dx + 1, -2.2 - hop), pt(q, s, dx + .7, 1), pt(q, s, dx - .2, 1)]), shade(body, .82));
  ell(x, q.x, q.y - (3.2 + hop) * s, 3.9 * s, 2.5 * s, body);
  if (deer && !far) ells(x, [[-1.6, -3.8], [.8, -2.9]].map(([dx, dy]) => [q.x + dx * s, q.y + (dy - hop) * s, .6 * s, .45 * s]), "rgba(240,225,195,.8)");
  ell(x, q.x + 4.1 * s, q.y - (deer ? 5.4 : goat ? 4.8 : 3.8) * s - hop * s, 1.7 * s, 1.5 * s, body);
  if (!far) ell(x, q.x + 4.6 * s, q.y - (deer ? 5.7 : goat ? 5.1 : 4.1) * s - hop * s, .34 * s, .4 * s, "#241a12");
  poly(x, [pt(q, s, 3.2, (deer ? -6.4 : goat ? -5.8 : -4.8) - hop), pt(q, s, 2.4, (deer ? -8 : goat ? -7.2 : -6.2) - hop), pt(q, s, 4.2, (deer ? -6.6 : goat ? -6 : -5) - hop)], shade(body, .82));
  if (goat && !far) poly(x, [pt(q, s, 3.8, -6.2 - hop), pt(q, s, 3.2, -7.8 - hop), pt(q, s, 4.8, -6.4 - hop)], "#e6dcc4"); // horn nubs on the kid
}


// Which animals paint far (level of detail, above): only inside a viewport at follow-ish zoom — with no
// viewport the whole island paints full detail exactly as before, and zoomed in (o.zoom in CSS px per world
// px, about 0.88 at phone follow; o.scale/2 stands in for it, the backing scale at the capped 2x) the sprite
// is big enough that its detail shows, so everything is full. At follow zoom an animal is full detail within
// 80 world px of the player (about 70 CSS px on a phone) or 70 of the viewport centre (so panning an animal
// to the middle of the screen brings its detail back), and far beyond both. Pure in o, so still deterministic.
export function animalFar(v, o, vp, p) {
  if (!vp) return false;
  const zoom = Number.isFinite(o.zoom) && o.zoom > 0 ? o.zoom : Number.isFinite(o.scale) && o.scale > 0 ? o.scale / 2 : 1;
  if (zoom >= 1.35) return false;
  const pl = o.player;
  if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y)) {
    const q = Iso.toScreen(v, pl.x + .5, pl.y + .5);
    if (Math.hypot(p.x - q.x, p.y - q.y) <= 80) return false;
  }
  return Math.hypot(p.x - (vp.x + vp.width / 2), p.y - (vp.y + vp.height / 2)) > 70;

}
