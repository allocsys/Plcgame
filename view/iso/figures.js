// Figures (plan.md R4.4): the castaway animated by what he is doing (poseOf gives the numbers
// over time, drawPlayer blends between poses) and the companion dog. Dynamic only, never cached.
import { ell, ells, line, poly, polys, pt, shade } from "./paint.js";

// The castaway, animated by what he is doing. pose is an act name (chop, fish, sleep, ...), "walk", or null for idle.
// Every pose is a few numbers over time: a crouch, a lean, where each hand is, and an optional tool or effect.
export function poseOf(pose, t) {
  const P = Math.PI, sin = Math.sin;
  let bob = sin(t * 2) * .45, lean = 0, crouch = 0, swing = 0;
  let handL = [-4.7, -4.9], handR = [4.7, -4.9], tool = null, lying = false, sitting = false, kneel = false;
  const cyc = (speed, ph = 0) => (t * speed + ph) % 1; // 0..1 loop
  // Sibling acts that share a family (bending to work, hammering) still differ: a per-act phase, pace and
  // depth from the act name, so no two acts paint the same picture. Deterministic, like everything here.
  const hash = typeof pose === "string" ? [...pose].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) : 0;
  const ph = (hash % 7) / 7;
  switch (pose) {
    case "walk": bob = Math.abs(sin(t * 9)) * 1.5; swing = sin(t * 9) * 2.6;
      handL = [-4.7, -4.9 - swing * .55]; handR = [4.7, -4.9 + swing * .55]; break;
    case "chop": { const k = cyc(.9), up = k < .55 ? k / .55 : 1 - (k - .55) / .45; // raise slow, strike fast
      lean = up * 2.2; crouch = up * 1.2; handL = [1.5 + up * 2, -11 + up * 4.5]; handR = [3 + up * 2, -9.6 + up * 4.5]; tool = "axe"; break }
    case "fish": { const cast = Math.max(0, sin(t * .85)) ** 6; // mostly still, now and then a cast flicks the rod
      crouch = .8; lean = .8 + cast * 1.6; handL = [3.4, -6.4 + sin(t * 1.8) * .5 - cast * 3]; handR = [5, -5.6 + sin(t * 1.8) * .5 - cast * 4.4]; tool = "rod"; break }
    case "hunt": { const k = cyc(.7), th = k < .6 ? 0 : sin((k - .6) / .4 * P); // crouch, then thrust
      crouch = 2.4; lean = 1.4 + th * 2; handL = [2 + th * 3.4, -6.8]; handR = [4.6 + th * 3.4, -6]; tool = "spear"; break }
    case "bow": { const draw = (sin(t * .9) + 1) / 2; // bow arm out, string hand drawn to the cheek, aim swaying
      crouch = .7; lean = .6 + sin(t * 1.3) * .35; handL = [7.6, -9.6 + sin(t * 1.3) * .5]; handR = [2.6 - draw * 1.6, -10.8 + sin(t * 1.3) * .5]; tool = "bow"; break }
    case "forage": case "bed": case "dry": case "collect": case "check": case "fill": case "gather": case "search": case "stash": case "retrieve": { const bend = (sin(t * (2 + (hash % 3) * .35) + ph * 6.3) + 1) / 2, deep = .82 + (hash % 4) * .14;
      crouch = bend * 2.6 * deep; lean = bend * 2.4 * deep; handL = [-3.4, -4.6 + bend * 2.6]; handR = [3.8 + (hash % 3) * .5, -4.4 + bend * 3];
      tool = pose == "fill" ? "cup" : pose == "dry" || pose == "collect" ? "strip" : pose == "check" || pose == "search" ? "snare"
        : pose == "stash" || pose == "retrieve" ? "bundle" : pose == "bed" ? "leaves" : pose == "forage" ? "berries" : null; break }
    case "plant": kneel = true; lean = 1.5; { const pat = (sin(t * 2.6) + 1) / 2; // kneeling, pressing seed into the soil
      handL = [2.2, -2.6 + pat * 1.1]; handR = [4.4, -2.6 + (1 - pat) * 1.1]; tool = "seed"; break }
    case "harvest": { const k = cyc(.8), reach = k < .5 ? sin(k * P) : sin((k - .5) * P); // pluck, then drop it in the pile
      crouch = 1 + reach; lean = 1 + reach * 1.4; handL = [-3.2, -4.2]; handR = [3 + reach * 4.4, -6.4 + reach * 2.6]; tool = "berries"; break }
    case "dig": { const k = cyc(1.1), push = k < .5 ? k * 2 : 2 - k * 2;
      crouch = 1.6 + push; lean = 1.2 + push * 1.6; handL = [1.2 + push * 2.4, -7.4 + push * 3.4]; handR = [3.6 + push * 2.4, -5.8 + push * 3.4]; tool = "shovel"; break }
    case "fire": case "stoke": case "boil": crouch = 2.7 + (hash % 3) * .35; lean = 1.35 + (hash % 4) * .22;
      handL = [2.6 + sin(t * 7 + ph * 9) * 1.1, -3.6]; handR = [4.4 - sin(t * 7 + ph * 9) * 1.1, -3.2]; tool = pose == "boil" ? "pot" : "sparks"; break;
    case "light": crouch = 2.6; lean = 1.9; // striking a light for the torch, held low between his knees
      handL = [2.4 + sin(t * 9) * .8, -3.2]; handR = [4.8 - sin(t * 9) * .8, -4.6]; tool = "torchlight"; break;
    case "cook": crouch = 3; lean = 1.8; // crouched over the pot, stirring in a slow circle
      handL = [2.2, -3.4]; handR = [4.6 + sin(t * 3.2) * 1.3, -3.8 + Math.cos(t * 3.2) * .7]; tool = "pot"; break;
    case "salt": crouch = 2.7; lean = 2; // scraping salt from the boiling pot's rim
      handL = [2.4, -3.2]; handR = [4.8 + sin(t * 4.4) * 1.5, -2.9 + Math.cos(t * 4.4) * .45]; tool = "saltpot"; break;
    case "cure": { const rub = sin(t * 5.2); // rubbing salt into a strip, both hands working
      crouch = 1.1; lean = 1.3; handL = [2.6 + rub * 1.2, -5.6]; handR = [5.2 - rub * 1.2, -5.2]; tool = "cure"; break }
    case "shelter": case "make": case "spear": case "rack": case "set": case "repair": case "hut": case "expand": case "insulate": case "storage": case "firepit": case "hearth": case "lookout": case "garden": case "bench": { const k = cyc(1.25 + (hash % 5) * .09, ph), hit = k < .5 ? k * 2 : 2 - k * 2;
      crouch = .95 + (hash % 4) * .22; lean = .65 + (hash % 3) * .18 + hit; handL = [-3.8 + (hash % 3) * .4, -5.4]; handR = [4.2, -9.4 + hit * 4.6];
      tool = pose == "make" || pose == "repair" ? "needle" : pose == "spear" ? "carve" : pose == "set" ? "snare" : "hammer"; break }
    case "raft": { const pull = (sin(t * 1.7) + 1) / 2; // hauling a lashing tight, hand over hand
      crouch = 1.8 + pull * .8; lean = 1.6 + pull * 1.2; handL = [3.4 + pull * 2.6, -5.4 + pull * 1.6]; handR = [5.8 - pull * 1.4, -4.6 + pull * 1.2]; tool = "rope"; break }
    case "launch": { const shove = (sin(t * 1.5) + 1) / 2; // shoulder to the raft, legs braced, heaving her off the sand
      crouch = 1.4; lean = 3 + shove * 1.3; swing = 2.4; bob = shove * .5;
      handL = [6.4, -8.6 + shove * .8]; handR = [7.4, -7.4 + shove * .8]; tool = "push"; break }
    case "climb": { const step = sin(t * 3.4); // up the ladder, hands and feet alternating
      bob = Math.abs(sin(t * 3.4)) * 1.1; swing = step * 1.8; lean = .7;
      handL = [-2.6, -13.6 + step * 2.2]; handR = [2.6, -13.6 - step * 2.2]; break }
    case "eat": case "drink": { const lift = (sin(t * (2.6 + ph)) + 1) / 2;
      handL = [-4.7, -4.9]; handR = [4.7 - lift * 3.4, -4.9 - lift * 6.4]; tool = pose == "eat" ? "food" : "cup"; break }
    case "sleep": lying = true; break;
    case "treat": sitting = true; handL = [-2.4, -3.4 + sin(t * 3) * .8]; handR = [1.8, -3.8 - sin(t * 3) * .8]; break;
    case "signal": handL = [-4.4, -15.4 + sin(t * 6) * 1.8]; handR = [4.4, -15.4 - sin(t * 6) * 1.8]; bob = Math.abs(sin(t * 6)) * 1.1; break;
    case "flash": lean = sin(t * 1.1) * .4; bob = sin(t * 1.6) * .3; // mirror high, shading his eyes, tilting for the glint
      handL = [-2.2, -12.6]; handR = [5.6 + sin(t * 2.2) * 1.1, -14.6 + Math.cos(t * 2.2) * .8]; tool = "mirror"; break;
    case "respects": kneel = true; lean = 1.1 + sin(t * .8) * .18; // kneeling at the grave, head bowed, hands clasped
      handL = [1.6, -4.4 + sin(t * .8) * .3]; handR = [3.2, -4.4 + sin(t * .8) * .3]; break;
    case "feed": crouch = 2.9; lean = 1.7; // down at the dog's level, offering a portion from an open hand
      handL = [-3.6, -3.6]; handR = [6.2 + sin(t * 1.9) * .6, -3.4 + Math.cos(t * 1.9) * .4]; tool = "food"; break;
    case "call": bob = Math.abs(sin(t * 3.2)) * .7; lean = sin(t * 3.2) * .5; // cupping a hand to his mouth, beckoning
      handL = [-1.8, -12.2]; handR = [5.4, -11.6 + sin(t * 6.4) * 1.7]; break;
    case "stay": lean = sin(t * 1.4) * .45; // palm out to the dog: stay. Head shaking slowly
      handL = [-4.7, -4.9]; handR = [6.6, -10.4 + sin(t * 1.4) * .5]; break;
    case "wear": case "strip": { const tug = (sin(t * (3.4 + ph)) + 1) / 2;
      handL = [-3.6, -13.4 + tug * 5]; handR = [3.6, -13.4 + tug * 5]; crouch = tug * .8; break }
    case "wait": sitting = true; lean = sin(t * 1.1) * .7; handL = [-3.6, -3.2]; handR = [3.6, -3.2]; break;
    default: { // idle: breath, the odd glance about, a blink
      const glance = sin(t * .45) > .86 ? 1 : sin(t * .45) < -.86 ? -1 : 0;
      lean = glance * .55; break }
  }
  return { bob, lean, crouch, swing, handL, handR, tool, lying, sitting, kneel };
}
// Blend two poses so changing work flows instead of snapping (lying down switches halfway).
// tint (C5) overrides the shirt colour so each companion reads distinctly;
// the hero passes none and keeps the outfit colour.
export function drawPlayer(x, p, s, t, pose, from, blend = 1, worn = {}, days = 0, torch = false, tint = null) {
  const sin = Math.sin;
  let { bob, lean, crouch, swing, handL, handR, tool, lying, sitting, kneel } = poseOf(pose, t);
  if (from !== undefined && from !== pose && blend < 1) {
    const a = poseOf(from, t), k = blend, lerp = (u, v) => u + (v - u) * k;
    bob = lerp(a.bob, bob); lean = lerp(a.lean, lean); crouch = lerp(a.crouch, crouch); swing = lerp(a.swing, swing);
    handL = [lerp(a.handL[0], handL[0]), lerp(a.handL[1], handL[1])];
    handR = [lerp(a.handR[0], handR[0]), lerp(a.handR[1], handR[1])];
    if (k < .5) { tool = a.tool; lying = a.lying; sitting = a.sitting; kneel = a.kneel }
  }
  const cyc = (speed, ph = 0) => (t * speed + ph) % 1;
  ell(x, p.x, p.y + 1.4 * s, lying ? 10 * s : 6 * s, 2.6 * s, "rgba(0,0,0,.35)");
  if (lying) { // asleep on his side, breathing slowly, Zzz drifting up
    const br = sin(t * 1.5) * .5;
    poly(x, [pt(p, s, -8.6, .4), pt(p, s, 3.4, .4), pt(p, s, 3.4, -3.4 - br), pt(p, s, -8.6, -3.2 - br)], "#5a4a3a");
    poly(x, [pt(p, s, 1.2, .2), pt(p, s, 6.4, .2), pt(p, s, 6.4, -4.4 - br), pt(p, s, 1.2, -4.2 - br)], tint || "#d9573f");
    ell(x, p.x + 8.4 * s, p.y - (2.6 + br * .4) * s, 3.1 * s, 3 * s, "#f0cfa0");
    poly(x, [pt(p, s, 5.6, -4.4 - br), pt(p, s, 11, -4.4 - br), pt(p, s, 9.8, -6.6 - br), pt(p, s, 6.8, -6.6 - br)], "#4a3220");
    for (let n = 0; n < 3; n++) {
      const ph = cyc(.32, n / 3), zx = 10.6 + ph * 3.4, zy = -7.6 - ph * 7, zs = .7 + ph * 1.1;
      const a = "rgba(220,232,255," + (.85 * (1 - ph)).toFixed(3) + ")";
      line(x, pt(p, s, zx - zs, zy - zs), pt(p, s, zx + zs, zy - zs), a, 1 * s);
      line(x, pt(p, s, zx + zs, zy - zs), pt(p, s, zx - zs, zy + zs), a, 1 * s);
      line(x, pt(p, s, zx - zs, zy + zs), pt(p, s, zx + zs, zy + zs), a, 1 * s);
    }
    return;
  }
  if (torch && !tool) handR = [5.6, -9.2 + sin(t * 2.2) * .4]; // a lit torch is held high, clear of the work
  const hipY = sitting ? -2.2 : kneel ? -3.1 - bob * .4 : -4.6 - bob + crouch;
  for (const side of [-1, 1]) { // legs and feet (crossed when sitting, one knee down when kneeling)
    if (kneel) {
      if (side < 0) poly(x, [pt(p, s, -1.8, hipY), pt(p, s, .4, hipY), pt(p, s, -1.2, 1.1), pt(p, s, -4.6, 1.1)], "#5a4a3a"); // shin flat on the ground
      else { poly(x, [pt(p, s, .6, hipY), pt(p, s, 2.8, hipY), pt(p, s, 4.4, -1.6), pt(p, s, 2.6, -1.2)], "#5a4a3a"); // thigh up
        poly(x, [pt(p, s, 2.6, -1.8), pt(p, s, 4.4, -1.6), pt(p, s, 4.8, .9), pt(p, s, 3.2, .9)], "#4c3e30"); ell(x, p.x + 5.4 * s, p.y + 1.1 * s, 1.5 * s, .8 * s, "#3a2e22") }
    } else if (sitting) {
      poly(x, [pt(p, s, side * 1.4, hipY), pt(p, s, side * 4.6, -.4), pt(p, s, side * 3.2, .8), pt(p, s, side * .6, -1.2)], "#5a4a3a");
    } else {
      const lx = side * 1.7 + (side < 0 ? swing : -swing);
      poly(x, [pt(p, s, lx - 1.15, hipY), pt(p, s, lx + 1.15, hipY), pt(p, s, lx + 1, .6), pt(p, s, lx - 1, .6)], "#5a4a3a");
      ell(x, p.x + (lx + .7) * s, p.y + .9 * s, 1.5 * s, .8 * s, "#3a2e22");
    }
  }
  const shY = hipY - 5.6, headY = shY - 3.2; // shoulder and head heights, leaning with the work
  const arm = (side, hand) => poly(x, [
    pt(p, s, lean + side * 2.7, shY + .3), pt(p, s, lean + side * 4.1, shY + 1),
    pt(p, s, hand[0] + .75, hand[1]), pt(p, s, hand[0] - .75, hand[1])], "#f0cfa0");
  arm(-1, handL); arm(1, handR);
  const OUTFIT = { shirt: "#d9573f", suit: "#3c4450", scrubs: "#4a9a8a", jacket: "#7a5a34", oilskin: "#c9a83c", leafcloak: "#4a7a3c", hidecoat: "#8a6238" };
  const shirt = tint || OUTFIT[worn.body] || "#d9573f";
  poly(x, [pt(p, s, -3.6, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, lean + 2.9, shY), pt(p, s, lean - 2.9, shY)], shirt);
  poly(x, [pt(p, s, 0, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, lean + 2.9, shY), pt(p, s, lean, shY)], shade(shirt, .86));
  poly(x, [pt(p, s, -3.6, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, 3.5, hipY - .1), pt(p, s, -3.5, hipY - .1)], "#4a3826"); // belt
  ell(x, p.x + lean * s, p.y + headY * s, 3.3 * s, 3.4 * s, "#f0cfa0");
  poly(x, [pt(p, s, lean - 3.3, headY - .8), pt(p, s, lean + 3.3, headY - .8), pt(p, s, lean + 2.2, headY - 3.5), pt(p, s, lean - 2.2, headY - 3.5)], "#4a3220");
  if (days > 2) { const bl = Math.min(2.6, .5 + days * .16); // a beard grows the longer he is out there
    poly(x, [pt(p, s, lean - 2.5, headY + 1.1), pt(p, s, lean + 2.5, headY + 1.1), pt(p, s, lean + 1.4, headY + 1.1 + bl), pt(p, s, lean - 1.4, headY + 1.1 + bl)], "#4a3220") }
  if (worn.head == "hidecap") { ell(x, p.x + lean * s, p.y + (headY - 2.2) * s, 3.9 * s, 2.1 * s, "#8a6238"); ell(x, p.x + lean * s, p.y + (headY - 3.1) * s, 2.7 * s, 1.6 * s, "#75522e") }
  const blink = (t % 3.7) < .12;
  for (const side of [-1, 1]) ell(x, p.x + (lean + side * 1.15) * s, p.y + (headY + .2) * s, .42 * s, (blink ? .1 : .55) * s, "#33261a");
  // Tools and effects, held in the right hand unless noted.
  const [hx, hy] = handR;
  if (tool == "axe") {
    const a = Math.atan2(hy - handL[1], hx - handL[0]);
    const ex = hx + Math.cos(a) * 6.4, ey = hy + Math.sin(a) * 6.4;
    line(x, pt(p, s, handL[0], handL[1]), pt(p, s, ex, ey), "#6b4a2e", 1.5 * s);
    poly(x, [pt(p, s, ex, ey), pt(p, s, ex + 2.6, ey - 1.6), pt(p, s, ex + 2.2, ey + 1.8)], "#9aa0a4");
    if ((t * .9) % 1 > .55 && (t * .9) % 1 < .72) for (let n = 0; n < 4; n++) // chips fly on the strike
      ell(x, p.x + (ex + 2 + n * 1.3) * s, p.y + (ey + 2.6 - n * .9) * s, .7 * s, .55 * s, "#c9a86a");
  } else if (tool == "rod") {
    const tip = [hx + 9.5, hy - 6.4 + sin(t * 1.8) * .8];
    line(x, pt(p, s, hx - 2.4, hy + 1.6), pt(p, s, tip[0], tip[1]), "#6b4a2e", 1.2 * s);
    const dip = sin(t * 2.6) > .82 ? 1.4 : 0;
    line(x, pt(p, s, tip[0], tip[1]), pt(p, s, tip[0] + 1.6, 1.8 + dip), "rgba(230,240,250,.8)", .7 * s);
    ell(x, p.x + (tip[0] + 1.6) * s, p.y + (1.6 + dip) * s, 1.1 * s, .8 * s, "#d9573f");
  } else if (tool == "spear") {
    line(x, pt(p, s, handL[0] - 4.4, hy + 1.2), pt(p, s, hx + 7.6, hy - 1.4), "#6b4a2e", 1.3 * s);
    poly(x, [pt(p, s, hx + 7.6, hy - 2.2), pt(p, s, hx + 10.6, hy - 1.2), pt(p, s, hx + 7.6, hy - .2)], "#c9cbc2");
  } else if (tool == "hammer") {
    line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.8, hy - 3.4), "#6b4a2e", 1.3 * s);
    poly(x, [pt(p, s, hx + 1.2, hy - 4.6), pt(p, s, hx + 4.6, hy - 4.6), pt(p, s, hx + 4.6, hy - 2.6), pt(p, s, hx + 1.2, hy - 2.6)], "#8a8f93");
  } else if (tool == "shovel") {
    line(x, pt(p, s, handL[0], handL[1]), pt(p, s, hx + 3.4, hy + 4.6), "#6b4a2e", 1.3 * s);
    poly(x, [pt(p, s, hx + 2.2, hy + 4.2), pt(p, s, hx + 5.4, hy + 4.2), pt(p, s, hx + 4.6, hy + 7.6), pt(p, s, hx + 3, hy + 7.6)], "#8a8f93");
    if ((t * 1.1) % 1 > .45 && (t * 1.1) % 1 < .62) for (let n = 0; n < 3; n++) // clay flies on the lift
      ell(x, p.x + (hx + 5 + n * 1.4) * s, p.y + (hy + 4 - n * 1.1) * s, .7 * s, .55 * s, "#a97a52");
  } else if (tool == "needle") {
    line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.2, hy - 1.4), "#d9dee2", .8 * s);
    line(x, pt(p, s, hx + 2.2, hy - 1.4), pt(p, s, handL[0], handL[1]), "rgba(240,230,210,.75)", .6 * s);
  } else if (tool == "sparks") {
    for (let n = 0; n < 3; n++) {
      const ph = cyc(1.6, n / 3);
      ell(x, p.x + (4.6 + sin(ph * 7 + n) * 1.6) * s, p.y + (-2.6 - ph * 4.6) * s, .65 * s, .65 * s, "rgba(255,190,90," + (.9 * (1 - ph)).toFixed(3) + ")");
    }
  } else if (tool == "pot") { // the cooking pot before him, steam curling up as he stirs
    poly(x, [pt(p, s, 1.6, -1.2), pt(p, s, 7.4, -1.2), pt(p, s, 6.6, 1.2), pt(p, s, 2.4, 1.2)], "#4a4a52");
    ell(x, p.x + 4.5 * s, p.y - 1.2 * s, 2.9 * s, .9 * s, "#7a5a34");
    line(x, pt(p, s, hx, hy), pt(p, s, 4.5, -1.6), "#6b4a2e", 1.1 * s);
    for (let n = 0; n < 3; n++) {
      const ph = cyc(.5, n / 3);
      ell(x, p.x + (3.6 + n * .9 + sin(ph * 7 + n) * .8) * s, p.y + (-2.6 - ph * 5.5) * s, (.7 + ph * 1.1) * s, (.55 + ph * .8) * s, "rgba(225,232,235," + (.5 * (1 - ph)).toFixed(3) + ")");
    }
  } else if (tool == "food") ell(x, p.x + hx * s, p.y + hy * s, 1.7 * s, 1.3 * s, "#c98a4a");
  else if (tool == "cup") poly(x, [pt(p, s, hx - 1.3, hy - 1.4), pt(p, s, hx + 1.3, hy - 1.4), pt(p, s, hx + .9, hy + 1), pt(p, s, hx - .9, hy + 1)], "#7a9ab0");
  else if (tool == "bow") { // the bow bent at full draw, arrow nocked toward the right
    const top = [handL[0] + 1.6, handL[1] - 7.6], bot = [handL[0] + 1.6, handL[1] + 7.6];
    line(x, pt(p, s, top[0], top[1]), pt(p, s, handL[0] + 3.4, handL[1]), "#6b4a2e", 1.3 * s);
    line(x, pt(p, s, handL[0] + 3.4, handL[1]), pt(p, s, bot[0], bot[1]), "#6b4a2e", 1.3 * s);
    line(x, pt(p, s, top[0], top[1]), pt(p, s, hx, hy), "rgba(240,230,210,.85)", .7 * s);
    line(x, pt(p, s, bot[0], bot[1]), pt(p, s, hx, hy), "rgba(240,230,210,.85)", .7 * s);
    line(x, pt(p, s, hx, hy), pt(p, s, handL[0] + 9.6, hy + .4), "#8a6d46", .9 * s);
    poly(x, [pt(p, s, handL[0] + 9.6, hy - .4), pt(p, s, handL[0] + 12, hy + .4), pt(p, s, handL[0] + 9.6, hy + 1.2)], "#c9cbc2");
  } else if (tool == "mirror") { // the polished shell disc, catching the light as he tilts it
    ell(x, p.x + hx * s, p.y + hy * s, 2.5 * s, 2.5 * s, "#e8e2cc");
    ell(x, p.x + (hx - .7) * s, p.y + (hy - .7) * s, 1.3 * s, 1.3 * s, "rgba(255,252,230,.95)");
    const gl = .5 + .5 * sin(t * 4.4);
    line(x, pt(p, s, hx - 4.4 * gl, hy), pt(p, s, hx + 4.4 * gl, hy), "rgba(255,244,190,.8)", .9 * s);
  } else if (tool == "saltpot") { // the pot boiled dry, white salt crusted in it
    poly(x, [pt(p, s, 1.6, -1.2), pt(p, s, 7.4, -1.2), pt(p, s, 6.6, 1.2), pt(p, s, 2.4, 1.2)], "#4a4a52");
    ell(x, p.x + 4.5 * s, p.y - 1.3 * s, 2.8 * s, .95 * s, "#f2eee2");
    line(x, pt(p, s, hx, hy), pt(p, s, 4.5, -1.7), "#6b4a2e", 1.1 * s);
  } else if (tool == "cure") { // a strip over a frame, salt specks falling as he rubs
    line(x, pt(p, s, 1.8, 1.2), pt(p, s, 1.8, -7.4), "#6b4a2e", 1.1 * s);
    line(x, pt(p, s, 1.8, -7.4), pt(p, s, 8.2, -7.4), "#7d5836", 1.1 * s);
    poly(x, [pt(p, s, 3.4, -7.2), pt(p, s, 6.6, -7.2), pt(p, s, 6.2, -2.4), pt(p, s, 3.8, -2.4)], "#c98a6a");
    for (let n = 0; n < 3; n++) { const ph = cyc(1.8, n / 3);
      ell(x, p.x + (4 + n * 1.1) * s, p.y + (-4.6 + ph * 3.4) * s, .5 * s, .5 * s, "rgba(242,238,226," + (.9 * (1 - ph)).toFixed(3) + ")") }
  } else if (tool == "torchlight") { // the unlit torch angled down, sparks catching at its head
    line(x, pt(p, s, hx - 3.4, hy - 3.6), pt(p, s, hx + 1.6, hy + 2.2), "#6b4a2e", 1.5 * s);
    ell(x, p.x + (hx - 3.8) * s, p.y + (hy - 4.2) * s, 1.7 * s, 2.1 * s, "#7a5a34");
    for (let n = 0; n < 3; n++) { const ph = cyc(2.2, n / 3);
      ell(x, p.x + (hx - 3.8 + sin(ph * 8 + n) * 1.3) * s, p.y + (hy - 5.4 - ph * 3.6) * s, .6 * s, .6 * s, "rgba(255,190,90," + (.9 * (1 - ph)).toFixed(3) + ")") }
  } else if (tool == "rope") { // the lashing looped round the raft logs, hauled tight
    line(x, pt(p, s, .6, -1.4), pt(p, s, 9.2, -1.4), "#c9b083", 1.2 * s);
    line(x, pt(p, s, .6, .8), pt(p, s, 9.2, .8), "#b39a6a", 1.2 * s);
    line(x, pt(p, s, hx, hy), pt(p, s, 8.6, -.4), "#c9b083", 1 * s);
    ell(x, p.x + 8.8 * s, p.y - .4 * s, 1.3 * s, 1 * s, "#a8844e");
  } else if (tool == "push") { // wash sloshing at his braced feet as the raft shifts
    for (let n = 0; n < 3; n++) { const ph = cyc(1.1, n / 3);
      ell(x, p.x + (4.6 + ph * 5.4) * s, p.y + (1.6 + n * .9) * s, (1.6 + ph * 2.2) * s, .8 * s, "rgba(190,225,250," + (.55 * (1 - ph)).toFixed(3) + ")") }
  } else if (tool == "berries") ells(x, [[0, 0], [1.4, .7], [.6, -1.1]].map(([dx, dy]) => [p.x + (hx + dx) * s, p.y + (hy + dy) * s, .85 * s, .85 * s]), "#c94a5a");
  else if (tool == "seed") { ell(x, p.x + 3.4 * s, p.y + .6 * s, 3.4 * s, 1.3 * s, "#4a3520");
    poly(x, [pt(p, s, 3.4, .2), pt(p, s, 2.2, -2.2), pt(p, s, 3.6, -1.4)], "#5d9b52");
    poly(x, [pt(p, s, 3.6, .2), pt(p, s, 5, -2.4), pt(p, s, 3.8, -1.4)], "#4a8a4a"); }
  else if (tool == "carve") { line(x, pt(p, s, handL[0], handL[1]), pt(p, s, handL[0] + 5.6, handL[1] + 1.8), "#a9825a", 1.4 * s);
    line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.4, hy + 1.2), "#d9dee2", 1 * s); }
  else if (tool == "snare") { ell(x, p.x + 5.2 * s, p.y + 1.2 * s, 4.4 * s, 1.7 * s, "rgba(217,201,163,.9)");
    ell(x, p.x + 5.2 * s, p.y + 1.2 * s, 3 * s, 1.05 * s, "rgba(0,0,0,.18)"); }
  else if (tool == "strip") { line(x, pt(p, s, 1.8, 1.2), pt(p, s, 1.8, -8.2), "#6b4a2e", 1.1 * s);
    line(x, pt(p, s, 1.8, -8.2), pt(p, s, 8.6, -8.2), "#7d5836", 1.1 * s);
    poly(x, [pt(p, s, 4, -8), pt(p, s, 6.8, -8), pt(p, s, 6.4, -3.4), pt(p, s, 4.4, -3.4)], "#c98a6a"); }
  else if (tool == "bundle") { ell(x, p.x + 5 * s, p.y + .6 * s, 3.6 * s, 2.2 * s, "#a9825a");
    line(x, pt(p, s, 2.2, -.6), pt(p, s, 7.8, 1.6), "rgba(90,64,36,.7)", .9 * s); }
  else if (tool == "leaves") ells(x, [[2.6, .8, 3.6, 1.6], [5.6, .2, 3.2, 1.5], [4.2, -.8, 3, 1.4]].map(([dx, dy, rx, ry]) => [p.x + dx * s, p.y + dy * s, rx * s, ry * s]), "#4a7a3c");
  if (torch) { // the carried flame, in the right hand, flickering with t alone
    const fl = sin(t * 11) * .5 + sin(t * 23) * .3;
    line(x, pt(p, s, hx - .8, hy + 2.6), pt(p, s, hx + .6, hy - 3.4), "#6b4a2e", 1.5 * s);
    ell(x, p.x + (hx + .8 + fl * .4) * s, p.y + (hy - 5.2) * s, 2 * s, 3 * s, "rgba(255,150,50,.9)");
    ell(x, p.x + (hx + .8 + fl * .3) * s, p.y + (hy - 4.6) * s, 1.1 * s, 1.9 * s, "rgba(255,210,110,.95)");
    for (let n = 0; n < 3; n++) { const ph = cyc(1.9, n / 3);
      ell(x, p.x + (hx + 1 + sin(ph * 9 + n) * 1.4) * s, p.y + (hy - 7 - ph * 4) * s, .55 * s, .55 * s, "rgba(255,190,90," + (.85 * (1 - ph)).toFixed(3) + ")") }
  }
}


// The companion dog, dynamic only (never in the static cache): trotting at your heels while you
// walk, sitting and wagging while you work, curled asleep when you sleep, standing wary while
// wild. Same LOD rule as the animals — near the player he is full detail; a dog left staying far
// away paints the plain silhouette. Deterministic in t like every other sprite.
// A companion's name-initial tag (C5): a small pill over the head in their
// colour, so who is who reads at phone zoom without a label wall.
export function drawNameTag(x, p, s, initial, colour) {
  const w = 9 * s, h = 8 * s, cx = p.x, cy = p.y - 19.5 * s;
  x.save();
  x.beginPath();
  if (typeof x.roundRect === "function") x.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
  else x.rect(cx - w / 2, cy - h / 2, w, h);
  x.fillStyle = colour || "#3f7fd9"; x.fill();
  x.strokeStyle = "rgba(255,255,255,.65)"; x.lineWidth = Math.max(1, .8 * s); x.stroke();
  x.fillStyle = "#fff"; x.font = "700 " + Math.max(7, 6.4 * s) + "px system-ui";
  x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(String(initial || "?").slice(0, 1).toUpperCase(), cx, cy + .4 * s);
  x.restore();
}

// What a companion is doing, in small text under their feet (shown while a plan plays back).
export function drawTaskLabel(x, p, s, text) {
  x.save();
  x.font = "600 " + Math.max(9, 5.2 * s) + "px system-ui";
  x.textAlign = "center"; x.textBaseline = "top";
  x.lineWidth = Math.max(2, 1.6 * s); x.strokeStyle = "rgba(10,18,12,.8)"; x.lineJoin = "round";
  x.strokeText(text, p.x, p.y + 4 * s);
  x.fillStyle = "#fff"; x.fillText(text, p.x, p.y + 4 * s);
  x.restore();
}

export function drawDog(x, p, s, dog, t, far, pose) {
  const body = "#8a5a36", dark = "#6b4226", cream = "#e3c9a3";
  const hurt = (dog?.injury || 0) > 0, wag = dog?.state === "tamed" ? Math.sin(t * 8) * 1.6 : 0;
  ell(x, p.x, p.y + 1.4 * s, 5.6 * s, 2.1 * s, "rgba(0,0,0,.3)");
  if (pose === "sleep") { // curled nose-to-tail, breathing slowly
    const br = Math.sin(t * 1.6) * .35;
    ell(x, p.x, p.y - 1.7 * s, 5.4 * s, (2.9 + br * .4) * s, body);
    if (!far) ell(x, p.x - 1.6 * s, p.y - 2.8 * s, 3 * s, 1.6 * s, shade(body, 1.12));
    ell(x, p.x + 4 * s, p.y - 1.2 * s, 2.3 * s, 1.7 * s, body); // head tucked on paws
    poly(x, [pt(p, s, 3.2, -2.6), pt(p, s, 2.4, -4.4), pt(p, s, 4.6, -3)], dark); // ear
    if (!far) ell(x, p.x + 5.6 * s, p.y - .8 * s, .55 * s, .45 * s, "#241a12"); // nose
    line(x, pt(p, s, -5.2, -1), pt(p, s, -3.4, .8), dark, 1.3 * s); // tail wrapped round
    return;
  }
  if (pose === "sit") { // haunches down, front legs straight, tail sweeping the ground
    line(x, pt(p, s, -3.6, -.4), pt(p, s, -6.4, .9 + wag * .5), dark, 1.4 * s);
    ell(x, p.x - 2.2 * s, p.y - 2.2 * s, 3.6 * s, 3 * s, body); // haunch
    polys(x, [0, 1].map(n => [pt(p, s, 1.4 + n * 1.8, -4.6), pt(p, s, 2.6 + n * 1.8, -4.6), pt(p, s, 2.8 + n * 1.8, 1.5), pt(p, s, 1.6 + n * 1.8, 1.5)]), dark);
    ell(x, p.x + .6 * s, p.y - 5.4 * s, 3.4 * s, 4.2 * s, body); // chest up
    if (!far) ell(x, p.x + 1.8 * s, p.y - 4.6 * s, 1.9 * s, 3 * s, cream);
    const hy = hurt ? -9.4 : -10.6;
    ell(x, p.x + 2.4 * s, p.y + hy * s, 2.7 * s, 2.3 * s, body);
    poly(x, [pt(p, s, .8, hy - 1.2), pt(p, s, .2, hy - 4.2), pt(p, s, 2.6, hy - 2)], dark); // ear up
    poly(x, [pt(p, s, 4.4, hy + .6), pt(p, s, 7.2, hy + 1.4), pt(p, s, 4.6, hy + 2)], body); // muzzle
    if (!far) { ell(x, p.x + 3.4 * s, p.y + (hy - .5) * s, .42 * s, .48 * s, "#241a12"); ell(x, p.x + 6.8 * s, p.y + (hy + 1.3) * s, .55 * s, .45 * s, "#241a12"); }
    if (!far && dog?.state === "tamed") line(x, pt(p, s, .4, hy + 2.6), pt(p, s, 4.4, hy + 3.4), "#b03a2e", 1.2 * s); // collar
    if (!far && hurt) poly(x, [pt(p, s, -3.4, -4.4), pt(p, s, -.6, -4.8), pt(p, s, -.4, -2.8), pt(p, s, -3.2, -2.4)], cream); // bandage
    return;
  }
  // Trot or stand: four legs (two far), tail up and wagging when tamed, low when wild or hurt.
  const trot = pose === "trot", bob = trot ? Math.abs(Math.sin(t * 9)) * .8 : Math.sin(t * 1.8) * .25;
  const swing = trot ? Math.sin(t * 9) * 1.9 : 0;
  polys(x, (far ? [-3.2, 3] : [-4, -2.2, 2.4, 4]).map((dx, n) => {
    const sw = n % 2 ? swing : -swing;
    return [pt(p, s, dx, -3.6 - bob), pt(p, s, dx + 1.3, -3.6 - bob), pt(p, s, dx + 1 + sw, 1.5), pt(p, s, dx - .2 + sw, 1.5)];
  }), dark);
  const tailUp = dog?.state === "tamed" && !hurt;
  line(x, pt(p, s, -5.4, -6.4 - bob), pt(p, s, -8.2, (tailUp ? -9.6 : -4.6) - bob + wag * .7), dark, 1.5 * s);
  ell(x, p.x, p.y - (5.6 + bob) * s, 5.8 * s, 3.3 * s, body);
  if (!far) { ell(x, p.x - 1.2 * s, p.y - (6.8 + bob) * s, 3.4 * s, 1.8 * s, shade(body, 1.12)); ell(x, p.x + .8 * s, p.y - (4.2 + bob) * s, 3.2 * s, 1.5 * s, cream); }
  const hy = (hurt ? -7.2 : -8.6) - bob;
  ell(x, p.x + 6.2 * s, p.y + hy * s, 2.8 * s, 2.3 * s, body);
  poly(x, [pt(p, s, 4.6, hy - 1.4), pt(p, s, 4, hy - 4.4), pt(p, s, 6.4, hy - 2.2)], dark); // ear
  poly(x, [pt(p, s, 8.2, hy + .4), pt(p, s, 11, hy + 1.2), pt(p, s, 8.4, hy + 1.9)], body); // muzzle
  if (!far) { ell(x, p.x + 7.2 * s, p.y + (hy - .5) * s, .42 * s, .48 * s, "#241a12"); ell(x, p.x + 10.6 * s, p.y + (hy + 1.1) * s, .55 * s, .45 * s, "#241a12"); }
  if (!far && dog?.state === "tamed") line(x, pt(p, s, 4.2, hy + 2.2), pt(p, s, 7.6, hy + 3), "#b03a2e", 1.2 * s); // collar
  if (!far && hurt) poly(x, [pt(p, s, -1.8, -7.6 - bob), pt(p, s, 1.2, -7.9 - bob), pt(p, s, 1.4, -5.6 - bob), pt(p, s, -1.6, -5.3 - bob)], cream); // bandage
}


export const dogPose = o => o.act === "sleep" ? "sleep" : o.walking || o.act === "walk" ? "trot" : o.dog?.state === "wild" ? "stand" : "sit";

