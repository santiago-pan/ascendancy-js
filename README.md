# Untitled space 4X

An original turn-based space strategy game: a 3D star cluster joined by star lanes, colonies built tile by tile, a sprawling tech web and modular ship design. See [PLAN.md](PLAN.md) for the roadmap.

## Layout

| Package | What it is |
|---|---|
| `packages/sim` | Game rules. Pure TypeScript, deterministic, no rendering. Runs headless in Node. |

Coming in later milestones: `packages/content` (game data + schemas) and `packages/client` (3D starmap + UI).

## Develop

Requires Node 22.

```bash
npm install
npm run typecheck
npm test
```

## Sim ground rules

- **Game state is plain JSON-safe data.** That gives save/load and checksums for free.
- **All randomness goes through `Rng`**, whose state lives in `GameState`. Never use `Math.random()`.
- **Players and the AI change the game only through `Command`s**, validated and applied in `resolveTurn`.
- **A turn is a fixed pipeline of phases:** orders → production → research → growth → movement → combat → diplomacy → events.
- **Golden checksums** in the tests pin the rules. If one changes, either you meant to change the rules (update the snapshot with `npx vitest -u`) or you found a determinism bug.
