# Plcgame - The Hollow Crown

A browser RPG where **you bring your own API key** (Claude, OpenAI or Gemini) and the AI runs the story as narrator, director, companion or advisor.

## Play
Open `index.html` (or the deployed site), pick a provider, paste your key, and go. The key is stored only in your browser (localStorage) and sent only to the provider you choose.

## How it works
- **Code owns the rules**: map, movement, HP, stats, inventory and d20 rolls are handled by the game engine.
- **AI owns the story**: it narrates, requests skill checks (the engine rolls) and proposes outcomes as JSON.
- **Switchable roles**: Narrator, Director, Companion, Advisor, changeable any time.
- No backend. Autosaves in the browser.

## Deploy
Static site: import the repo into Vercel (no build settings needed).

## Roadmap
- Scenario picker and custom worlds
- Long-term memory (NPCs, factions, quest log)
- Character creation, combat, XP
- Portraits, sound, richer map
- Local model support
