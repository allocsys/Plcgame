# Implementation plan: remaining todos

State at writing (2026-12-16): main at `df4ce6b` (#118), 389/389 tests pass. Todos #1-#3 are done; #4-#12 are below.
Update (2026-12-16): Phase 1 (#4, #8) is implemented on `feat/spoilage-drying` off `cfa8185` (#119), 408/408 tests pass; #5-#7 and #9-#12 remain.
Update (2026-12-16): rendering performance pass on `perf/static-layer` (below); phases 2-6 unchanged.
Update (2026-12-16): Phase 2 (#6, #7) is implemented on `feat/carried-water` off `d0ad43d` (#121), 421/421 tests pass; #5 and #9-#12 remain.
Update (2026-12-16): Phase 3 (#5, #10) is implemented on `feat/gear-wear-tools` off `8cc7850` (#122), 432/432 tests pass; #9 and #11-#12 remain.
Update (2026-12-16): Phase 4 (#9) is implemented on `feat/traps-nets` off `6792b92` (#123), 444/444 tests pass; #11-#12 remain.
Update (2026-12-16): Phase 5 (#11) is implemented on `feat/exploration-sites` off `a00427a` (#124), 454/454 tests pass; #12 remains.
Update (2026-12-16): Phase 6 (#12) is implemented on `feat/night-predators` off `8fec034` (#125), 462/462 tests pass. All six phases are done; #4-#12 are complete.
Update (2026-12-16): expansion chunk A (zoom/pan) is implemented on `feat/zoom-pan` off `3f817f2` (#126); chunks B-G below remain.
Update (2026-12-16): expansion chunk B (weather) is implemented on `feat/weather` off `f35e45b` (#127); chunks C-G below remain.
Update (2026-12-16): expansion chunk C (moods, buffs and debuffs) is implemented on `feat/moods-buffs` off `cf69f31` (#128); chunks D-G below remain.
Update (2026-12-16): expansion chunk D (animals) is implemented on `feat/animals` off `26dff80` (#129); chunks E-G below remain.
Update (2026-12-16): expansion chunk E (buildings) is implemented on `feat/buildings` off `1a3616f` (#130); chunks F-G below remain.
All numbers are starting values, to be tuned by play.

## Rules for every phase
- One branch and PR per phase; merge when CI is green.
- `engine/` stays DOM-free; chance rolls use the passed `rng` or the world seed. No new LLM calls.
- New saved fields: default in `newGame`, validated in `cleanState`, covered by an old-save test. Bump `SAVE_V` and add a `MIGRATIONS` step in `turn.js` only if a field changes shape.
- New item: entry in `items.js`, icon in `view/icons.js`. New action: entry in `actions.js`, a `WORK` label in `turn.js`, stages in `steps.js`, commands in `intent.js`, craft entry in `craft.js` if built by hand.
- Keep `tests/coverage.test.mjs` passing with empty `GAPS`.
- Update README, run `scripts/check.mjs`, the tests and, for UI changes, `scripts/smoke.mjs`.

## Order
| Phase | Todos | Why here |
|---|---|---|
| 1 | #4 spoilage, #8 drying and smoking | Done. Fixes a real bug; food batches are used later by traps |
| 2 | #6 carried water, #7 containers | Done. Frees camps from the shore |
| 3 | #5 gear wear, #10 stone tools and line | Done. Tool model is needed by traps and predators |
| 4 | #9 traps and nets | Done. Needs batches and durability |
| 5 | #11 exploration sites | Done. Can give loot from all of the above |
| 6 | #12 night predators | Done. Balance last, against the final gear |

## Phase 1: spoilage and preservation (#4, #8) — done
**Bug:** `stock()` stamps `fresh[k]` only when the stack is empty, so a new catch added to old raw stock counts as spoiled.

1. Replace `fresh` with `batches: { item: [[count, time]] }` (at most 4 per item, merge the oldest). `inv[k]` stays the total.
2. Add `stock(s, k, n)` and `unstock(s, k, n)` (oldest first) and use them everywhere food changes: `forage`, `fish`, `hunt`, `eat`, `cook`, `discover`, legacy loot.
3. `items.js`: add `life` in ticks: fish and meat 24 (risky) / 72 (gone), berries 72, cooked 48 (risky) / 96. New item `dried`: gain 30, life 240.
4. `tick()` removes rotten batches and adds one note ("Some of your fish has rotted.").
5. Migration: old `fresh[k]` plus `inv[k]` becomes one batch.
6. Drying rack: action `rack` (4 wood, on a tile, saved as `racks`, at most 3).
7. Action `dry`: hang raw food on a rack; ready after 24 ticks of dry weather (rain pauses, sun on sand is faster). A burning fire beside the rack smokes it in 8 ticks. Saved as `drying: [{x,y,kind,n,done}]`; `collect` takes it.
8. Planner: a surplus of 3+ raw near a rack is hung; `dry` bills wood when smoking. `rack` and `drying` age in abandoned camps.
9. UI: oldest-batch warning in the pack, rack art in `isoview.js`, craft entry.

**Tests:** fresh plus old stock keeps separate ages; eat takes oldest; rot times; rain pauses drying; smoking; old save migrates.

## Phase 2: water (#6, #7) — done
1. Items `flask` (coconut or bamboo: found by foraging in forest, then `make`), holding 2 drinks; `pot` (later: 3 stones from phase 3) holding 4 and able to boil. As built: bamboo is its own item, foraged in the forest until a flask is made (1 bamboo, 1 leaves); the pot was clay dug and lined with what is at hand (3 wood, 2 leaves) until phase 3 swapped it to 3 stones. One flask and one pot can be made; loot may add more. Rain caught in a container counts clean; `boil` converts all carried dirty water and drinks one, or stores it when he is not thirsty.
2. State `water: { clean: n, dirty: n, risk }`, capacity from containers owned. `risk` is the worst pollution collected.
3. Actions: `fill` (shore, swamp, rain), `boil` extended to boil carried water at any fire (needs pot or bamboo flask). `drink` uses carried clean water, then a source, then carried dirty water.
4. Planner: thirst `supply` is `ready` with water carried; fill before trips longer than 8 steps; refill in passing.
5. HUD water count (clean and dirty), Check text for risk, container loot in camps.

**Tests:** capacity, drink order, boil makes safe, planner fills before a trip, camp far from water survives longer in a seeded run.

## Phase 3: durability and stone tools (#5, #10) — done
1. Replace `spear: true` with `tools: { spear: uses }`, same for `axe`, `knife`, `line`; garments get `wear` in ticks. Migrate `spear` to full uses. Update `chance`, `plenty`, `boarOdds`, `hud`, `craft`, `campOf`, `cleanLoot`, `isoview`.
2. Uses: spear 20, stone axe 30, knife 40, line 15; clothes lose wear faster in storm and work, and at 25% or less keep half the cold and rain out.
3. Item `stones`, action `gather` on rocks or hills (depletes via `STOCKS`).
4. Recipes: axe (2 stones, 1 wood: chop +1 haul), knife (2 stones: more hides and meat), line (4 leaves, 1 wood: fish +15%).
5. `repair` action costing about half the recipe. A break is a note and removes the bonus.
6. Planner: gather materials and remake before the next job that uses a broken or nearly broken tool.

As built: `tools[k]` is uses left, `null` for never had and `0` for broken, so the planner only remakes tools he has had (the spear keeps its learning rule for the first one). A use is one attempt at the job, win or lose; the knife wears on the hunt and pays out on the kill. Repair restores full uses/wear for about half the recipe and only before a break; a broken tool is remade. Clothes floor at half protection and never vanish (open question below). Garment lives are 336-960 ticks of wear; wear counts down awake, faster at work and in rain/storm, not in sleep. The phase 2 pot recipe swapped to 3 stones. Saves are version 7.

**Tests:** wear per use, break, repair, planner remake, save migration.

## Phase 4: traps and nets (#9) — done
As built: `set` builds the trap on the tile from its recipe (no pack item, like a rack), walking to a suitable tile and gathering first; unnamed, the place decides. Each of the first 24 ticks after setting rolls its own small chance from seed, tile and set time (snare 3% a tick, fish trap 3.5%, lifted by cover, tracks or a shoal, thinned by depletion), so about half of day-old traps have caught and the chance stops growing after a day. A catch left past a day is robbed with growing chance, certain after three. Checking resets the trap and spends one of its 6 uses, the last still counting, then it breaks. `stock()` gained a catch-time stamp so the catch ages in the trap. The planner checks a trap set 12+ ticks within 6 tiles when hungry with nothing ready to eat, before other food work. No save bump: `traps` defaults empty in `cleanState`, like carried water.
1. Recipes: `snare` (2 wood, 2 leaves; forest or grass), `fishtrap` (3 wood, 3 leaves; beside water).
2. State `traps: [{x,y,kind,set,checked,uses}]`, at most 4. Actions `set` and `check`.
3. Outcome is rolled on `check` from seed, position and set time: caught (more with elapsed time, capped at 24 ticks), empty, robbed (catch left too long) or broken. Catch goes through `stock()` with the time it was caught.
4. Traps respect tile depletion. Planner: check traps within 6 tiles when hungry. Map icon, journal line, camp aging.

**Tests:** same seed gives same result, robbed after delay, breaks after uses, cap.

## Phase 5: exploration sites (#11) — done
As built: placement prefers its ground (wreck on sand by the water, cave in rocks or hills, spring inland away from the lake), at least a third of the island from the start and apart from each other, relaxing distance before ground on cramped worlds. A site cannot be gone to, searched, drunk from at range or sheltered in by the planner until found (walking next to it), so nobody beelines to one; standing on it works found or not. The wreck loots 6 wood, a clay pot, a stone knife and a jacket once (15% injury, 35% in a storm). Searching the cave turns up 2-3 stones through the gather stock (20% a fall without a fire beside him, safe with one); `gather` works there too, and the cave shelters exactly like a built shelter, bed included. Spring water is pollution 0: drink and fill there count clean, no kettle by habit, and a found spring counts as water in reach for the planner. Discovery paints into the static map layers, joins the journal's Places found and leaves a story-memory lead, with no key moment and no extra call. No save bump: `sites` defaults unfound in `cleanState`; a legacy castaway has found none, but a looted wreck stays looted.
1. New `engine/sites.js`: 1 wreck, 1 cave, 1 spring placed from the world seed, like `animals()`, away from the start. Only `looted` and `seen` are saved.
2. Spring: clean unlimited water. Cave: natural shelter, stones, injury risk without a fire. Wreck: one-time loot (wood, container, knife, garment), injury risk, worse in storm.
3. Action `search`; kinds added to `KINDS`, `atKind`, `goto` and `intent.js`. Discovered on approach, shown on the map.
4. Journal entry and a lead in story memory, both without extra calls.

**Tests:** deterministic placement on walkable tiles for many seeds, loot once, old save works.

## Phase 6: night predators (#12) — done
As built: the roll is in `tick()` (`predatorTick`), one per night tick from day 3, using the turn's `rng`; `predatorRisk` is the single source for the chance (forest/swamp 4%, elsewhere 1%, shelter or cave a quarter of that, carried raw food half again, a burning fire beside him zero), so the planner and HUD ask the same question at dusk. Resolution reuses `boarOdds` and picks the better bet; a spear use is spent on a fight and fighting/fleeing train, as with a boar. A sleeper wakes with 60% (moved by intuition) or is mauled asleep. Failure is injury only, never direct damage, so death comes only through wounds left to bleed. Saved as `predators: { sign, met, last }` (the day the sign was found, whether one has closed in, the last encounter tick for the painter's eyes); no save bump, an old save has seen no sign, and a legacy castaway starts unwarned. The sign shows on the first at-risk night and nothing closes in that night, so first contact is at least a night later. The planner lights a fire before dark (`predatorDue`, risk 1% a tick or more, once a command), sleep lights or feeds one first for anyone who has seen the sign, and the HUD warns "predators tonight" at dusk when no fire will last the night. Its eyes glow beside him in the dynamic layer the night it closes in.
1. Engine roll each night tick away from safety. Base 4% in forest or swamp, 1% elsewhere; none on day 1 or 2.
2. Fire nearby blocks it, shelter cuts 75%; carried raw food raises it.
3. Resolve like `boarOdds`: fight (fighting, spear) or flee (sneaking); failure means injury. Sleepers get one chance to wake.
4. Planner: light a fire before dark when predators are likely; HUD warning at dusk; log lines.
5. Sign-of-danger line the night before first contact.

**Tests:** seeded simulations for risk bands: with fire about zero deaths, exposed sleeper at real but survivable risk. As built (2,000 nights each): by a fire 0 encounters; exposed forest sleeper 28.6% encounter, 19.7% hurt; sheltered forest sleeper 7.8% / 4.8%; open ground awake 7.8%; raw food in the forest 39.8% against 28.6% plain; no deaths in any band.

## Rendering performance — done (`perf/static-layer`)
Ambient repaint used to repaint the whole island every frame (about 41,800 canvas ops, 7,278 fills, ~18ms a frame in headless Chrome at phone size; idle rAF about 28fps). Now the static picture is cached in offscreen layers, one per diagonal band (i+j) so occlusion stays exact, blitted cropped to the viewport with only dynamic bits repainted (sparkle, animals, player, flames, pennants, strips, cursor, ambient, night tint). Warm frame: about 1,180 ops, 253 fills, ~1ms; idle rAF about 54fps headless. Also: viewport culling, backing resolution capped at 2x (already was), no canvas backing-store reset per frame, no ambient double-draw during playback, adaptive ambient rate (60/30/20fps). Tree/grass sway is frozen into the layers at t=0 (under a world pixel); all other animation is unchanged. Layers rebuild on island/camp/view/scale change only. Perf guard tests in `tests/isoview.test.mjs`.

## Expansion
Joe's next round, one branch and PR per chunk, under the same rules as the phases above.
- [x] A. Zoom and pan — done (`feat/zoom-pan`): drag pans, pinch and wheel zoom toward the pointer (0.5x-3x of the follow zoom, never out past fit), camera centre clamped inside the island plus a margin, tap-versus-pan threshold so a pan never walks or skips playback, a tap while manual held a beat so double-tap means follow again, Follow button / double-tap / 0 / arrow keys glide back to follow, +/- zoom from the keyboard. Manual view stays manual through playback and walking; the Follow button is the way back. Pure math in `view/iso.js` with unit tests; static layers re-render at the new scale only once a gesture settles.
- [x] B. Weather — done (`feat/weather`): fog, heatwave, thunderstorm and calm clear join clear/rain/cold snap/storm (overcast/drizzle stay transitional). Days come in seeded spells (35% keep yesterday, else draw from the odds table; chain restarted every 30 days so a day costs at most 30 rolls), nothing saved. One `WEATHER` effects table (chill, fire drain, work/sight, wetness, thirst/dry/spoil/rest/predator multipliers, fire-lighting, lightning) blended over the evening turn and threaded through tick, chance, drying, spoilage, discovery, predators and rest; windfall chopping the day after a storm. Forecast is the castaway's seeded guess at tomorrow (intuition/background set accuracy), shown in HUD badge, journal and status line; planner fills before heat, gathers wood before cold/storm, roofs before thunder, and sleep never stays exposed under lightning. Painter weather (fog veils, heat shimmer, golden calm, frost edges, storm darkening, streaks, lightning) is dynamic-only in `finish()`, so static layers never rebuild for sky; CSS overlay matches and reduced motion drops streaks and flash.
- [x] C. Moods, buffs and debuffs — done (`feat/moods-buffs`): new `engine/mood.js` beside `conditions.js` (deprivation stays the body, mood is how he is bearing up; no duplication). Mood 0-100 starts at 55 (steady, neutral modifiers, so a new castaway and every old save play as before) and drifts at most 0.4 a tick toward a computed target, no jitter; bands despairing/low/steady/hopeful/elated. Drivers: food variety over the last 72 ticks (distinct kinds, cooked/dried up, raw monotony down), shelter/bed/fire comfort, weather (calm/clear up, fog/storm/heat down, cover halves the drag), injury/illness, discoveries, signal progress, loneliness over days (halved while hopeful/inspired), last rest quality, low needs, and the active effects themselves; willpower (grit) damps the negative drivers. Ten named timed effects in one table — well-fed, rested, inspired, hopeful, warmed, homesick, chilled, feverish, sore, lonely — each with duration, opposite, mood pull and fx in the one modifiers table (odds, pace, need drain, rest, predator wake, xp), summed with the band and clamped (odds ±8 points, pace 0.85-1.2, drain 0.8-1.25, rest 0.7-1.25, wake ±15 points, xp 0.7-1.3) so balance cannot explode. Triggers: varied/cooked meal (well-fed), raw-only or one-food stretch (homesick), good sleep under cover (rested), bare-ground sleep or fresh injury (sore), discovery or skill level (inspired), signal lit (hopeful), waiting/sleeping by a fire (warmed), cold/wet or a storm night exposed (chilled, plus homesick), illness 2+ (feverish), dawn from day 4 with mood under 60 and no hope (lonely). Same kind refreshes quietly, opposites cancel/replace, at most 6 active, gain/expiry lines in the log. Planner: low mood with every need at 35+ takes a comfort before hard work (cook and eat, eat varied ready food, rest by a fire, or light one), once a command; sore/feverish will not choose a hunt himself (typed orders still go ahead) and risky gathering ahead is skipped. HUD mood badge plus effect badges with ticks left (new face/spark/home/person icons), character-sheet Mood drivers and Effects sections, journal Spirits line, mood and effects in the AI status text. Saved additively as `mood`, `effects: [{kind, until}]`, `meals: [{kind, at}]` and `lastRest`, validated in `cleanState`; no `SAVE_V` bump, an old save starts steady with none. All numbers are starting values. Tests: `tests/mood.test.mjs`.
- [x] D. Animals — done (`feat/animals`): one `ANIMALS` table in survival.js (homes, spots, shore, hunt bonus, meat, hide/shell/feathers, snake bite, sign, journal note) drives placement, chance, yields, status and journal; deer, boar and fish are placed first so their spots are unchanged, and no two animals share a tile. Five new kinds: goats (hills/rocks, hunted for meat and a hide, kid beside some), crabs (shore, foraged for easy small food that turns fast), snakes (swamp/forest, hunted for meat with a bite risk win or lose, halved by sneaking, venom may sicken), turtles (shore, slow and easy, meat plus a shell that carries one drink but cannot boil, hatchling beside some) and birds (forest/grass nests: forage for eggs and feathers, hunt for meat and feathers, chick beside some). New items crab, eggs, feathers and shell with icons; crab and eggs cook, dry, spoil on their own clocks (crab 18/48, eggs 48/96), carry their own raw risk (45%/20%) and count as mood-variety kinds; feathers sew a feather cloak (6 feathers, 2 leaves). Snares on a nest take meat and feathers, fish traps among crabs take a crab out of the forage stock; the planner treats a crab shore as a raw-food source for cooking and walks named yields (crab, eggs, feathers, shell) to the right animal. Taps hunt prey and forage crabs/nests, plain commands name the new animals and items, the painter draws and animates all five (graze, scuttle, slither, plod, hop/flap) in the dynamic layer. Nothing new is saved; an old save gains the wildlife and defaults the new items empty. Tests: `tests/animals.test.mjs`.
- [x] E. Buildings — done (`feat/buildings`): five structures in one `BUILDINGS` table (recipe, cap, ground, info) with ten actions (`hut`, `storage`, `stash`, `retrieve`, `firepit`, `lookout`, `climb`, `garden`, `plant`, `harvest`), each with WORK label, stages, intent commands, craft entry, item-menu entries, tile tap/describe, journal section, HUD badges/scene and painter art in the static layers (hut replaces the tent, garden state in the cache signature). Hut (6 wood, 4 leaves, 1 hide, max 6) upgrades a shelter in place — the tile stays in `shelters` and joins `huts` — for better rest (1.3 with a bed), halved cold, quartered wet chill and weather mood drag, predator risk cut to a tenth, +10 mood comfort; prep builds the shelter first when there is none to upgrade. Storage pit (4 wood, 2 stones, max 2) holds 12 portions; stored batches are `[count, stockedStamp, putInTime]`, age at half rate, rot in the pit eventually, and retrieve credits half the pit time back to the stamp; planner stashes surplus, retrieves when hungry, eat/cook prep fetches stored food first. Stone firepit (4 stones, max 3): fires burn 30 ticks not 20 (stoke cap too), light in storm/thunder, weather drain halved, smoking 1.5x. Lookout (8 wood, 2 leaves, max 2): forecast accuracy +0.15 and discovery reach 2 while standing there, `climb` spots sites within 3 and reads animal sign within 2, predator sign a night early and night risk halved. Garden plot (3 wood, 3 leaves, max 3, grass/forest/hills): plant 2 berries, harvest 5 after a nominal 72 ticks, weather-paced (rain 1.5x, cold/storm 0.5x), crop rots 96 ticks after ripe; planner harvests when ripe and hungry, plants with spare berries. Planner never builds unasked; building prep gathers the recipe ahead (planting forages for berries instead of billing them, so coverage `GAPS` stays empty). Saved additively as `huts`, `stores`, `firepits`, `lookouts`, `gardens`, validated in `cleanState`, no `SAVE_V` bump; legacy aging weathers them like shelters/racks (hut follows its shelter, stone firepit remains, stored food ages at the pit rate, crops ripen or rot). Tests: `tests/buildings.test.mjs`.
- [ ] F. Workbenches and tools
- [ ] G. Items and flows

## Open questions
- Should rotten food vanish (planned) or stay in the pack as risky food? Answered in Phase 1: it vanishes.
- Should breaking clothes ever leave the castaway with none? Answered in Phase 3: no, they floor at worn-out half protection and can be repaired.
- Should predators be able to kill in one night, or only injure? Answered in Phase 6: only injure; death comes through wounds left to bleed.
