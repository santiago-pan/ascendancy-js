# Plan: an original space 4X in the mould of *Ascendancy*

## 0. Framing

This is an original game. It has its own name, setting, species, tech tree, art, music and text. Game mechanics aren't owned by anyone, so the systems that made the 1995 game good are all available to use: a rotating 3D star cluster joined by star lanes, colonies built tile by tile on a planet grid, a sprawling tech web, modular ship design, and a handful of strange alien species.

None of the original's assets or text go into this project. That covers its `.cob` archives, graphics, music, race names and portraits, tech names and descriptions. The DOS copy at `/Users/santiago/Documents/DOS/Ascendancy` is a **reference to play**, not a source of content.

Working title: **TBD**. Pick a name early, because it shapes the setting.

---

## 1. Use the DOS copy as a reference (1–2 weeks, runs alongside Phase 2)

- Run it in **DOSBox-X** or **DOSBox Staging** on macOS. The install has `ascend.exe` plus `ANTAG.EXE`, the tougher "Antagonizer" AI build, and both are worth playing.
- Play 3–4 full games at different cluster sizes and AI settings. Keep a **mechanics journal** in your own words. Write down how things *work* and *feel*, not their names or wording:
  - Pacing: how many turns until the first colony ship, the first contact, the first war. How long a whole game runs.
  - Colony loop: how tile types, adjacency and population caps interact. What makes a planet "good".
  - Research: how wide or deep the tree is, how often a new tech lands, and which techs change the game.
  - Ships: slot limits by hull size, the power/range tradeoffs, how combat resolves.
  - AI behaviour: expansion speed, how war gets declared, how the difficulty modes differ. The README says the harder modes give the AI industry/research bonuses and a diplomatic bias against the player, which is a good, simple model for difficulty.
  - **Pain points to fix:** micromanagement load, late-game turn length, UI friction, how hard the AI actually is.
- Record a few short screen captures for *your own* reference on feel and timing. Keep them out of the repo.

**Output:** `docs/reference-notes.md`, a list of mechanics with a keep / change / drop call on each.

---

## 2. Game design doc (2–3 weeks)

Write `docs/design.md` before writing much code. Key decisions:

| Area | Decision to make | Suggested direction |
|---|---|---|
| Setting | Why is the cluster contested? | Something original, e.g. a collapsing precursor gate network |
| Species | 7–10 playable species | Each with **one rule-bending ability**, not just stat bonuses |
| Map | Cluster generation | Seeded 3D point cloud → star lanes from a pruned Delaunay graph; sizes S/M/L |
| Planets | Surface model | Hex or square grid; tile types (fertile / mineral / exotic / barren); size sets grid size |
| Colony | Build loop | Buildings on tiles, **adjacency bonuses**, population fills tiles; outputs: Food, Industry, Research, Influence |
| Research | Tech structure | A web of ~80–120 techs in 4–5 branches; unlocks buildings, ship parts, abilities |
| Ships | Design | Hull size → slot count; parts: drive, power, weapons, shields, scanners, special |
| Movement | Lanes | Lane travel between systems, free movement inside a system |
| Combat | Resolution | Turn-based tactical battle inside a system (simple), with an auto-resolve option |
| Diplomacy | Model | Attitude score + treaties (peace, trade, research sharing, alliance) |
| Victory | Conditions | Conquest, tech/ascension project, council vote (pick 2–3) |
| Difficulty | AI tiers | Fair / Advantaged / Hostile, like the reference: output bonuses plus a diplomatic bias |

All balance numbers live in **data files** (JSON/YAML), never in code, so balancing is just editing data.

---

## 3. Tech stack and architecture

**Recommendation: TypeScript throughout.**

- **`packages/sim`**: pure TypeScript game rules. No rendering and no DOM. Deterministic, using a seeded RNG and integer or fixed-point maths where it matters. Runs headless in Node for tests and AI-vs-AI soak runs.
- **`packages/client`**: Three.js for the 3D starmap and system view; a UI layer (React or Svelte) for the colony grid, research, ship designer and diplomacy screens.
- **`packages/content`**: species, techs, buildings, parts and planet types as validated JSON, with a schema in Zod.
- **Desktop build:** Tauri. Web build for free.
- *Alternative:* Godot 4 if you'd rather have an editor-driven workflow. The same sim/view split still applies.

**Core architecture rules:**

1. **Game state is plain data.** It serializes to JSON, so save/load comes free.
2. **The player and the AI issue the same commands** (`BuildOnTile`, `QueueResearch`, `DesignShip`, `MoveFleet`, …). The sim validates them and applies them during turn resolution.
3. **Turn resolution is a pipeline of phases:** production → research → growth → movement → combat → diplomacy → events. Each phase is a pure function with its own tests.
4. **The AI is its own module** that reads state and emits commands, with no special access. Difficulty is a set of rule modifiers, not cheating code paths.
5. **A replay log** records the seed plus commands per turn, so any game can be replayed exactly. This is invaluable for debugging.

```
ascendancy/            (rename once the title is chosen)
├── docs/              reference-notes, design, balance
├── packages/
│   ├── sim/           rules, turn pipeline, galaxy gen, AI
│   ├── content/       data files + schemas
│   └── client/        renderer + UI
└── tools/             balance sims, content validator
```

---

## 4. Milestones

Each milestone ends with something playable or testable.

| # | Milestone | Done when | Est. |
|---|---|---|---|
| M1 | **Skeleton** | Monorepo, sim package with seeded RNG and turn loop, CI running tests | 1 wk |
| M2 | **Cluster** | Seeded galaxy generation; rotatable, zoomable 3D starmap with lanes; click into a system view | 2–3 wk |
| M3 | **Colonies** | Planet grid, buildings, adjacency, population growth, the four outputs; colony screen UI | 3–4 wk |
| M4 | **Research** | Tech web loaded from data, research queue, unlocks wired to buildings and parts; tech screen | 2 wk |
| M5 | **Ships & movement** | Ship designer, shipyards, fleets, lane travel, colonizing new planets. **First real "explore & expand" game loop** | 3–4 wk |
| M6 | **Combat** | Tactical system battle + auto-resolve; planetary defences; invasion | 3–4 wk |
| M7 | **AI v1** | Utility-based AI that expands, researches, builds and fights; plays a full game vs. itself headless | 4–6 wk |
| M8 | **Diplomacy & species** | Contact, treaties, attitudes; every species' special ability implemented | 3 wk |
| M9 | **Victory, events, save/load** | Win conditions, random events, save/load, game setup screen | 2 wk |
| M10 | **Art, audio, polish** | Final art pass, music/SFX, tutorial, accessibility, performance | 4–8 wk |

**Rough total:** 7–10 months part-time for one developer with AI help. M2 to M5 is the core you should play early and often.

---

## 5. Art and audio (all original)

- **Planets:** procedural shaders (noise-based terrain, atmosphere, rings), so there's no texture-painting bottleneck.
- **Stars/nebulae:** a procedural skybox plus particle starfield.
- **Species portraits and buildings:** commission an artist, or use a consistent low-poly/stylized look you can make yourself. Pick the visual identity early (by M3) so UI work isn't redone.
- **Music/SFX:** commissioned or licensed with clear terms. Keep a `CREDITS.md` with the licence for every asset.

---

## 6. AI plan

- **Strategic layer:** utility scoring over goals (expand, develop, research, defend, attack) using weights per species personality.
- **Colony layer:** greedy tile placement that scores adjacency, re-run when new techs unlock buildings.
- **Military layer:** threat maps per system, fleet assignment, attack when the odds pass a threshold.
- **Difficulty:** Fair = no modifiers; Advantaged = +output; Hostile = +output, +research, and the diplomatic bias.
- **Testing:** nightly headless AI-vs-AI tournaments. Track win rate per species, game length, and turn time, to catch both balance problems and AI regressions.

---

## 7. Testing and quality

- Unit tests per turn phase. Property tests for galaxy generation: every system is reachable, and lane counts stay within bounds.
- Golden replays: fixed seed plus command log → the end state must match exactly. Any change to the sim that shifts the result is flagged.
- A content validator in CI: no dangling tech references, every unlock reachable, no orphan parts.
- Performance budget: AI turns under 2 s at the largest cluster size on an M-series Mac.

---

## 8. Risks

| Risk | Mitigation |
|---|---|
| Scope creep (4X games are huge) | Ship M1–M5 as a playable "explore & expand" slice before adding combat depth |
| AI quality | Build AI-vs-AI harness at M7 start; data-driven weights |
| Late-game micromanagement (a known weakness of the genre) | Colony governors / build templates; auto-resolve combat; fleet automation |
| Drifting too close to the reference | Design doc reviewed against the reference notes; original names and text, no assets or text taken from the DOS game |
| Art bottleneck | Procedural planets; lock visual style by M3 |

---

## 9. Immediate next steps

1. Install DOSBox-X and play a full game of the reference with the journal open.
2. Choose a working title and a one-paragraph setting pitch.
3. Scaffold M1: the monorepo, the sim package, the seeded RNG, the turn loop and CI.
4. Draft the species list and the tile/building model, since those two drive most of the design.
