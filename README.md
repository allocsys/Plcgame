# Plcgame - The Hollow Crown

A browser RPG where **you bring your own API key** (Claude, OpenAI or Gemini) and the AI runs the story as narrator, director, companion or advisor.

## Play
Open `index.html` (or the deployed site), pick a provider, paste your key, and go. The key is stored only in your browser (localStorage) and sent only to the provider you choose.

## How it works
- **Code owns the rules**: map, movement, HP, stats, inventory and d20 rolls are handled by the game engine.
- **AI owns the story**: it narrates, requests skill checks (the engine rolls) and proposes outcomes as JSON.
- **Switchable roles**: Narrator, Director, Companion, Advisor, changeable any time.
- **Smart model router** (`router.js`): with model set to `auto`, one shared engine picks the cheapest available model for the chosen provider, rotates between models, and cools down ones that are rate limited or unavailable. Providers are small data definitions in that file.
- No backend. Autosaves in the browser.

## Develop
`node scripts/check.mjs` (syntax) and `node --test tests/*.test.mjs` (router tests). Both run in GitHub Actions on every PR.

## Deploy
Static site: import the repo into Vercel (no build settings needed).

## Roadmap
- Scenario picker and custom worlds
- Long-term memory (NPCs, factions, quest log)
- Character creation, combat, XP
- Portraits, sound, richer map
- Local model support
