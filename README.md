# Untitled space 4X

An original turn-based space strategy game: a 3D star cluster joined by star lanes, colonies built tile by tile, a sprawling tech web and modular ship design. See [PLAN.md](PLAN.md) for the roadmap.

## Layout

| Package | What it is |
|---|---|
| `packages/content` | Game data as JSON (galaxy tables, terrain, buildings, colony rules, techs, ship parts and rules, AI personalities), validated by Zod schemas plus cross-reference checks at load. |
| `packages/sim` | Game rules. Pure TypeScript, deterministic, no rendering. Runs headless in Node. Reads its numbers from `content`. |
| `packages/ai` | Computer opponents. `planTurn(state, empireId)` reads only what that empire could see and returns ordinary `Command`s. Pure and deterministic; each empire's personality comes from the seed. |
| `packages/client` | Vite + React + Three.js: the 3D cluster map with fleets, system view, colony screen, research tree, ship designer and battle replays. |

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

It prints each empire's colonies, ships, research and output, the battles and invasions, and how long the AI took to plan.

The URL hash holds the cluster seed, size and empire count (`#seed=abc&size=medium&empires=4`), so a cluster can be shared or reloaded exactly.

## Sim ground rules

- **Game state is plain JSON-safe data.** That gives save/load and checksums for free.
- **All randomness goes through `Rng`**, whose state lives in `GameState`. Never use `Math.random()`.
- **Only exactly-specified maths in the sim:** `+ - * /`, `Math.sqrt`, `Math.round`. Not `Math.sin`, `Math.cbrt` and friends, which can differ between JS engines. Galaxy coordinates are integers.
- **Players and the AI change the game only through `Command`s**, validated and applied in `resolveTurn`.
- **A turn is a fixed pipeline of phases:** orders → production → research → growth → colonization → movement → combat → invasion → diplomacy → events.
- **Golden checksums** in the tests pin the rules. If one changes, either you meant to change the rules (update the snapshot with `npx vitest -u`) or you found a determinism bug.
