# Untitled space 4X

An original turn-based space strategy game: a 3D star cluster joined by star lanes, colonies built tile by tile, a sprawling tech web and modular ship design. See [PLAN.md](PLAN.md) for the roadmap.

## Layout

| Package | What it is |
|---|---|
| `packages/content` | Game data as JSON (galaxy tables, terrain, buildings, colony rules, techs, ship parts and rules, species, diplomacy, victory, difficulty, random events, AI personalities), validated by Zod schemas plus cross-reference checks at load. |
| `packages/sim` | Game rules. Pure TypeScript, deterministic, no rendering. Runs headless in Node. Reads its numbers from `content`. |
| `packages/ai` | Computer opponents. `planTurn(state, empireId)` reads only what that empire could see and returns ordinary `Command`s. Pure and deterministic; each empire plays its species' personality, and makes treaties and war from its attitudes and strength, and races for (or against) the Keystone Gate. |
| `packages/client` | Vite + React + Three.js: the 3D cluster map with fleets, system view, colony screen, research tree, ship designer, diplomacy screen, battle replays, game setup, save/load and the end-of-game screen. |

To rebalance, edit the JSON in `packages/content/src/data/`. The content tests catch broken references, and the sim's golden checksums will flag that the rules changed.

## Develop

Requires Node 22.

```bash
npm install
npm run dev        # client at http://127.0.0.1:5173
npm run typecheck
npm test
npm run build
```

Watch the AI play itself, headless:

```bash
npm run tournament -w @game/ai -- 4 medium 200 4   # games, cluster size, turns, empires
```

It prints each empire's species, colonies, ships, research and output; the battles, invasions, wars and treaties; where every pair of empires stands at the end; and how long the AI took to plan.

Opening the client with no hash shows the new-game screen. The URL hash holds a game's setup (`#seed=abc&size=medium&empires=4&species=krosk&difficulty=hostile&turns=250`; species, difficulty and turns are optional), so a link starts the same game for anyone.

A game is won by eliminating every rival, by completing a Keystone Gate (the last tech in the society branch unlocks it, and everyone is told when one is started), or, with a turn limit, on score. Games autosave every turn; the Save / load menu keeps named saves in the browser and exports or imports them as files.

In game: <kbd>R</kbd> research, <kbd>D</kbd> ship designer, <kbd>E</kbd> diplomacy, <kbd>Esc</kbd> back.

## Sim ground rules

- **Game state is plain JSON-safe data.** That gives save/load and checksums for free.
- **All randomness goes through `Rng`**, whose state lives in `GameState`. Never use `Math.random()`.
- **Only exactly-specified maths in the sim:** `+ - * /`, `Math.sqrt`, `Math.round`. Not `Math.sin`, `Math.cbrt` and friends, which can differ between JS engines. Galaxy coordinates are integers.
- **Players and the AI change the game only through `Command`s**, validated and applied in `resolveTurn`.
- **A turn is a fixed pipeline of phases:** orders → production → research → growth → colonization → movement → combat → invasion → diplomacy → events.
- **Golden checksums** in the tests pin the rules. If one changes, either you meant to change the rules (update the snapshot with `npx vitest -u`) or you found a determinism bug.
