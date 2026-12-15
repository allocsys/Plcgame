# Plcgame - The Hollow Crown

A browser RPG where **you bring your own API key** (Claude, OpenAI or Gemini) and the AI runs the story as narrator, director, companion or advisor.

## Play
Open `index.html` (or the deployed site), pick a provider, paste your key, and go. The key is stored only in your browser (localStorage) and sent only to the provider you choose.

**Running locally:** serve the folder over http, for example `python3 -m http.server` and open `http://localhost:8000`. Opening `index.html` directly (`file://`) works, but browsers block the ES-module 3D scene there, so you silently get the 2D map instead.

## How it works
- **Code owns the rules** (`engine.js`): map, movement, HP, stats, inventory, DCs, d20 rolls with crits, damage, healing and loot are all computed by code. DC comes from a risk tier plus a terrain modifier; damage dice scale with the tier; a single event never removes more than 60% of max HP; loot and healing happen only on a successful roll.
- **Time and rest**: every move, camp and rest advances a clock (12 ticks a day, the last 4 are night: checks get +2 DC and the 3D scene darkens). Rest only in a village (+50% HP) or at a camp you make (+25% HP, max 3 camps). Resting costs 4 ticks, so night may fall.
- **Combat**: when the AI flags an encounter (name and tier only) the engine runs turn-based rounds: attack (d20 + STR vs the tier DC, d6 + STR/2 damage), defend (+4 armour) or flee (DEX check). Enemy HP, attack bonus and damage come from the tier; night makes your attacks and escapes harder. The outcome is appended to the history for the next normal AI reply, so combat costs no extra LLM calls.
- **Winning**: reach the Hollow Tower to recover the crown. HP reaching 0 ends the game.
- **Story memory** (no extra LLM calls): the first reply also sets a scenario bible; each reply may add NPCs and facts (merged and capped by `engine.js`); when history passes 10 exchanges the next normal reply also returns a summary and old turns are dropped. All of it is saved and sent with every prompt.
- **AI owns the story**: it narrates and describes intent as JSON (stat, risk tier, stakes, result sentences). Any numbers or unrolled outcomes it sends are ignored.
- **Switchable roles**: Narrator, Director, Companion, Advisor, changeable any time.
- **Smart model router** (`router.js`): with model set to `auto`, one shared engine picks the cheapest available model for the chosen provider, rotates between models, and cools down ones that are rate limited or unavailable. Providers are small data definitions in that file.
- No backend. Autosaves in the browser.

## Visuals
The map is a procedural low-poly 3D diorama (`scene.js`, vendored three.js in `vendor/`, no external assets) with fog of war and a lantern marker. If WebGL or the script fails, the game falls back to the 2D emoji map. Animations respect `prefers-reduced-motion`.

## Develop
`node scripts/check.mjs` (syntax) and `node --test tests/*.test.mjs` (router and engine tests). Both run in GitHub Actions on every PR.

## Deploy
Static site: import the repo into Vercel (no build settings needed).

## Roadmap
- Scenario picker and custom worlds
- Factions and a quest log on top of the story memory
- Character creation, XP
- Portraits, sound, richer map
- Local model support

## License
All rights reserved, see `LICENSE`. The vendored three.js is MIT (`vendor/LICENSE-three.txt`).
