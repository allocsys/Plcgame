// Isometric terrain painter: draws the island's tiles (codes G, F, S, R, W, M, H) onto a 2D canvas
// context, back to front. Split by topic (plan.md R4.4): paint.js primitives, terrain.js tiles and
// trees, objects.js things standing on tiles, water.js sparkle and reflections, footprints.js the
// trail, figures.js player and dog, animals.js, overlays.js ring/ambient/eyes, weather.js sky and
// seasons, scene.js drawScene with the static-layer cache. Needs Iso (iso.js) for the projection.
// No DOM access except making offscreen canvases for the cache (feature-detected, injectable via
// o.makeCanvas), so tests can pass a recording stub. Deterministic for a given o.time in seconds.
// This file assembles the same IsoView API.
import { LOOK, shade } from "./paint.js";
import { drawTerrain } from "./terrain.js";
import { reflectionSource } from "./water.js";
import { poseOf } from "./figures.js";
import { WIND, SEASON_TINT, seasonFx, WX_TINT, weatherFx } from "./weather.js";
import { drawScene } from "./scene.js";

export default { LOOK, shade, drawTerrain, drawScene, weatherFx, WX_TINT, seasonFx, SEASON_TINT, poseOf, reflectionSource, WIND };
