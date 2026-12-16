# Plcgame - Island survival

A browser survival game where **you bring your own API key** (Claude, OpenAI or Gemini). You wake up on a shore and type what you want to do ("let's fish", "find shelter before dark"). The AI turns that into a short plan and tells the story; the game code rolls every chance and keeps every number. Survive as long as you can, or light signal fires to be rescued.

## Play
Open `index.html` (or the deployed site), pick a provider, paste your key, and go. The key is stored only in your browser (localStorage) and sent only to the provider you choose.

**Running locally:** serve the folder over http, for example `python3 -m http.server`, and open `http://localhost:8000`.

## How it works
- **You only type intent.** There is no inventory, hunting or fighting menu. Plain commands ("fish", "chop wood then light a fire") are read by the game itself (`intent.js`) with no AI call; for anything else, one AI call returns up to 6 steps from the action menu (and optionally a route of land tiles). The engine finds places itself: `fish` and `drink` walk to the nearest shore, `chop` and `hunt` to the nearest forest, `cook` to a fire, `signal` to the rocks, and `goto` accepts a kind (`water`, `forest`, `rocks`, `sand`, `grass`, `fire`, `shelter`) instead of coordinates. The actions are: `forage`, `fish`, `hunt`, `chop`, `drink`, `eat`, `cook`, `fire`, `shelter`, `sleep`, `treat`, `signal`, `wait`. The AI plans, the engine rolls. Taps need no AI at all: tapping a tile on the map walks there, tapping a pack item in the hotbar opens a small menu (use it, cook it, or Check what it does) instead of using it at once, and the game starts and plays without an API key (the key is only for free-form text and the story).
- **Narration**: after a plain command the AI is asked for story only at key moments (first visit to a terrain, nightfall, new injury or illness, death or rescue, the periodic summary); routine actions get a built-in line. Settings has "AI story": key moments (default), always or off. Free-form text always uses the AI.
- **Suggested actions** come from your state (thirst, hunger, cold, wounds, wood) with no AI call; story choices from the AI are added on turns where it was asked anyway.
- **Code owns the rules** (`survival.js`): the map, movement, the clock, needs, chances, injuries and results. The plan is validated first, then run tick by tick. Anything the AI says about numbers or outcomes is ignored, and a plan stops early if you get badly hurt or use up the 48-tick budget of one command.
- **Needs**: hunger and thirst, warmth and shelter, energy and sleep, injury and illness. A day is 24 ticks and the last 8 are night (cold). Fire and shelter keep you warm. HP reaching 0 ends the game.
- **Weather**: each day has one weather, rolled by the engine from the world seed (day 1 is always clear; about 62% of days are clear, 20% rain, 10% cold snaps, 8% storms), so it needs no extra LLM call and no saved state. Rain, cold and storms chill you on top of day or night (a shelter keeps most of it out), rain and storms burn open fires down faster (a fire on a sheltered tile is safe), outdoor jobs are harder unless you are sheltered, and in a storm you cannot light a fire in the open until you have a shelter. The HUD shows a weather badge, the world gets a matching overlay (rain streaks, storm darkness and lightning, frost), the AI is told the weather in the status line, and suggestions put a shelter first when it turns foul.
- **Terrain and animals**: swamps (slow, the best place for herbs, too wet to build on) and hills (slow climbing). Deer, boar and fish shoals sit on fixed spots derived from the world seed (`animals` in `survival.js`, nothing saved): deer and boar give two meat, boar hurt more often, fishing beside a shoal is easier, and `hunt` walks to the nearest forest or animal.
- **Odds**: every roll comes from the character and the world (`chance` in `survival.js`). Each skill level adds 4% to the chance of its own act and takes 5% off its time (never below half); hunting also uses sneaking and a quiet build; being tired, hungry or thirsty, injured or ill costs chance; night without a fire, bad weather (unless sheltered), a spear and shoals or deer tracks all move it. Lighting a fire is a roll too: dry tinder 80%, wet wood in rain 20% less, cover helps, firemaking helps; a failure wastes one wood and the planner simply gathers more and tries again. Skilled gatherers also get a bigger yield. A boar that notices you charges and the character fights (fighting skill, spear) or runs (sneaking, build), whichever is the better bet, with injury as the price; fighting and fleeing train their skills. Seeded balance simulations in `tests/odds.test.mjs` keep these bands honest.
- **Goal**: endless survival by default. The optional ending: light a signal fire on the rocks on 3 different days and a ship answers.
- **Story memory** (no extra LLM calls): the first reply also sets a story bible; each reply may add people and leads (merged and capped by `memory.js`); when the history gets long the next reply also returns a summary and old turns are dropped. All of it is saved and sent with every prompt, and shown in the Journal.
- **Smart model router** (`router.js`): with the model set to `auto`, one shared router picks the cheapest available model for the chosen provider, rotates between models, and cools down ones that are rate limited or unavailable. Providers are small data definitions in that file.
- **Local models**: pick "Local server" in Settings and give an OpenAI-compatible address (default `http://localhost:11434/v1` for Ollama; LM Studio uses `http://localhost:1234/v1`). No key is needed. The server must allow this page's origin (Ollama: `OLLAMA_ORIGINS`, LM Studio: enable CORS), and the browser may ask to let the site reach your local network.
- **Saved games**: the running game autosaves; from the menu you can keep up to 8 named games, download one as a JSON file and open it again (also on another device). Save files carry a format version, and older ones are migrated on load (`turn.js`).
- **Keyboard and screen readers**: focus the map, move with the arrow keys and press Enter to act on a tile; new log lines are read out; focus stays put between turns. `tests/contrast.test.mjs` keeps the palette readable.
- No backend. Autosaves in the browser.

## Visuals
The island is drawn on a 2D canvas as an isometric view (`iso.js` for the math, `isoview.js` for the painter): grass, forest with trees, sand, raised rocks, swamps, hills and water, with deer, boar and fish shoals, with the player, shelters and fires drawn in the right order, a blue tint at night and a glow around fires. A camera zooms in and follows the player (smoothly while walking, stopping at the map edges, in `iso.js`: `zoomFor`, `frame`, `toWorld`), so the island stays readable on a phone; taps are mapped back through the camera to the tile you meant. When you give a command the player walks the route the engine recorded. Animations respect `prefers-reduced-motion`. The interface uses one palette (the `--c-*` tokens in `style.css`) and one set of line icons (`icons.js`) instead of emoji, so it looks the same on every device. No external assets.

## Files
`index.html`, `style.css`, `game.js` (UI), `turn.js` (prompt, reply reading, saves), `intent.js` (plain commands without the AI), `survival.js` (rules), `memory.js` (story memory), `router.js` (AI providers), `iso.js` and `isoview.js` (view), `icons.js` (UI icons), `sfx.js` (sounds).

## Develop
`node scripts/check.mjs` (syntax) and `node --test tests/*.test.mjs` (unit tests). Both run in GitHub Actions on every PR. Work on branches and merge through PRs; documentation-only changes skip CI.

**Browser smoke test** (by hand, not in CI, nothing added to the repo's dependencies): in any scratch folder run `npm i playwright-core`, then from the repo `PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node scripts/smoke.mjs`. It serves the repo, opens it in headless Chrome at phone size with no API key, plays a few turns, opens the menu, journal, craft panel, item menu and settings, checks that nothing overflows the screen and that the console stays clean. Set `CHROME` for another Chrome path and `SHOTS=/dir` to save screenshots.

**Pacing:** plans play back over time (walking, work with a progress bubble, moving clock and needs). Tap the island or press Escape to skip; add `?fast` to the URL to turn playback off (the smoke test uses it).

**Live-key check** (by hand, costs a few small calls): `ANTHROPIC_API_KEY=... OPENAI_API_KEY=... GEMINI_API_KEY=... node scripts/live.mjs` runs an opening and a command per provider. Then on the deployed site: add a key in Settings, check the opening story appears, type a free-form command and see the walk and results, reload and see the game is still there, and check the browser console for errors.

## Deploy
Static site: import the repo into Vercel (no build settings needed). Only `main` deploys.

## Roadmap
- Live testing and tuning of the prompt with all three providers

## License
All rights reserved, see `LICENSE`.
