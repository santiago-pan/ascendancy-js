# Lanefall

An original turn-based space strategy game: a 3D star cluster joined by star lanes, colonies built tile by tile, a sprawling tech web and modular ship design. See [PLAN.md](PLAN.md) for the roadmap.

**[Play it in your browser](https://santiago-pan.github.io/lanefall/)**: every push to `main` deploys there.

![The Lanefall title screen](docs/screenshots/title.webp)

## Screenshots

| | |
|---|---|
| ![Choosing a species on the new-game screen](docs/screenshots/new-game.webp) | ![The star cluster in cycle 81, with a fleet's orders open](docs/screenshots/cluster.webp) |
| **New game.** Eight species, each with its own trait and home world. | **The cluster.** Empires, fleets and star lanes on a 3D map. |
| ![A colony's surface as a globe of hex tiles](docs/screenshots/colony.webp) | ![A star system with its planets in orbit](docs/screenshots/system.webp) |
| **Colonies.** Build tile by tile on a globe you can turn and zoom. | **Systems.** Each star's planets, their orbits and who holds them. |
| ![The research web](docs/screenshots/research.webp) | ![The ship designer](docs/screenshots/designer.webp) |
| **Research.** A web of techs across four branches, with how many cycles each one takes. | **Ship design.** Fit hulls with drives, weapons, shields and armour. |

## Layout

| Package | What it is |
|---|---|
| `packages/content` | Game data as JSON (galaxy tables, terrain, buildings, colony rules, techs, ship parts and rules, species, diplomacy, victory, difficulty, random events, AI personalities), validated by Zod schemas plus cross-reference checks at load. |
| `packages/sim` | Game rules. Pure TypeScript, deterministic, no rendering. Runs headless in Node. Reads its numbers from `content`. |
| `packages/ai` | Computer opponents. `planTurn(state, empireId)` reads only what that empire could see and returns ordinary `Command`s. Pure and deterministic; each empire plays its species' personality, and makes treaties and war from its attitudes and strength, and races for (or against) the Keystone Gate. |
| `packages/client` | Vite + React + Three.js: the 3D cluster map with fleets, system view, colony screen, research tree, ship designer, diplomacy screen, round-by-round 3D battles and their replays, game setup, save/load and the end-of-game screen, plus procedural shaders, synthesized sound and music, the tutorial and settings. |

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

Opening the client with no hash shows the title screen, with Continue (from the autosave), New game, Load game and Settings. The URL hash holds a game's setup (`#seed=abc&size=medium&empires=4&species=krosk&difficulty=hostile&turns=250`; species, difficulty and turns are optional; `turns` is the time limit in cycles), so a link starts the same game for anyone.

Empires start with a homeworld and no ships. Orbital Yards lets a colony build a shipyard, which turns out one ship a cycle; the first designs have no lane drive, so they can only fly between the planets of their own system until Lane Drives is researched. The navy has a limit, raised by shipyards, dry docks and fleet commands (one of each per colony), so a few strong ships and well-defended worlds count for more than a swarm.

Battles you're part of are fought round by round in a 3D battle scene, with their own music and sound. Before each round you give every gun a target (or let your captains choose), and ships can evade instead of firing. Weapons differ: lasers are accurate, ion cannons wear shields down, plasma hits hard but misses more, and particle beams cut through shields. Your choices are kept with the cycle's orders, so the sim stays deterministic; battles between computer empires resolve on their own, and every battle can be replayed from the cycle report.

A game is won by eliminating every rival, by completing a Keystone Gate (the last tech in the society branch unlocks it, and everyone is told when one is started), or, with a time limit, on score. Time is counted in cycles: one cycle is one turn, in which fleets fly, colonies build, labs research and battles are fought. Games autosave every cycle; the Save / load menu keeps named saves in the browser, each with a map of the cluster as you knew it and a few figures about your empire, and exports or imports them as files (drop one on the menu to add it).

Make the trailer (needs Google Chrome and ffmpeg; takes about 10 minutes):

```bash
npm run trailer    # writes media/lanefall-trailer.mp4
```

It plays an AI-only game for 140 cycles, films scripted scenes of it in headless Chrome on a stepped clock, from its own dev server that ignores file edits, records the game's own music and sounds in time, and joins them with ffmpeg. The scenes and captions are in `tools/trailer/record.mjs`. `npm run trailer -- sound` starts again from a later stage (`game`, `film`, `sound` or `encode`). For a quick look at the picture alone, with `npm run dev` running: `STEP=6 TRAILER_URL=http://127.0.0.1:5173/ node tools/trailer/record.mjs`; its frames go to `tools/trailer/out/frames/`.

In game: <kbd>Shift</kbd>+<kbd>Enter</kbd> ends the cycle (hover End cycle for reminders of anything left to do), <kbd>R</kbd> research, <kbd>D</kbd> ship designer, <kbd>E</kbd> diplomacy, <kbd>Esc</kbd> back, <kbd>?</kbd> all the controls.

New players get a coach: tips that move on as you do what they suggest. Settings (top bar) cover volume, music and sound effects, reduced motion (it follows the system setting by default), a colour-blind-safe set of empire colours, and restarting the tips. They're kept in the browser.

## Art and sound

All of it is generated by the code: planet, star and nebula shaders, canvas-drawn sprites, WebAudio sound effects and a generative score. There are no asset files. See [CREDITS.md](CREDITS.md).

## Sim ground rules

- **Game state is plain JSON-safe data.** That gives save/load and checksums for free.
- **All randomness goes through `Rng`**, whose state lives in `GameState`. Never use `Math.random()`.
- **Only exactly-specified maths in the sim:** `+ - * /`, `Math.sqrt`, `Math.round`. Not `Math.sin`, `Math.cbrt` and friends, which can differ between JS engines. Galaxy coordinates are integers.
- **Players and the AI change the game only through `Command`s**, validated and applied in `resolveTurn`.
- **A turn is a fixed pipeline of phases:** orders → production → research → growth → colonization → movement → combat → invasion → diplomacy → events.
- **Golden checksums** in the tests pin the rules. If one changes, either you meant to change the rules (update the snapshot with `npx vitest -u`) or you found a determinism bug.
