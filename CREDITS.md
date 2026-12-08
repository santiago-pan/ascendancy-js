# Credits

Everything you see and hear in the game is made by the game's own code. There are no image, texture, model, font, music or sound files, and nothing is taken from any other game.

## Art

| What | How it is made | Where |
|---|---|---|
| Planets | GLSL shaders: fractal value noise for terrain, oceans with specular glints, ice caps, lava, gas-giant bands, clouds, a lit atmosphere rim and city lights on settled worlds' night side. Each planet's look comes from its kind and id. | `packages/client/src/render/shaders.ts` |
| Stars | A shader with moving surface granulation and limb darkening, plus a generated glow sprite. | `shaders.ts`, `textures.ts` |
| Nebula and sky | A procedural nebula sphere coloured from one of several palettes by the cluster's seed, and a random starfield. | `shaders.ts`, `textures.ts` |
| Glows, selection rings, fleet markers | Drawn at runtime on a canvas. Gas-giant rings are generated geometry. | `packages/client/src/render/textures.ts` |
| Interface | HTML and CSS. Fonts are the system's own. | `packages/client/src/styles.css` |

## Sound

| What | How it is made | Where |
|---|---|---|
| Sound effects | Synthesized with WebAudio from oscillators, filtered noise and envelopes. | `packages/client/src/audio/sound.ts` |
| Music | A generative ambient score: slow detuned-saw chord pads in D dorian (D phrygian while you're at war) and randomly timed bell tones, through a generated reverb. It never repeats exactly. | `packages/client/src/audio/sound.ts` |

## Palettes

The colour-blind-safe empire colours follow the Okabe–Ito palette (Okabe and Ito, *Color Universal Design*, 2002), lightened to read on a dark background. A list of colours isn't copyrightable; the source is credited for reference.

## Libraries

| Library | Licence |
|---|---|
| [Three.js](https://threejs.org) | MIT |
| [React](https://react.dev) | MIT |
| [Zod](https://zod.dev) | MIT |
| [Vite](https://vite.dev), [Vitest](https://vitest.dev), [TypeScript](https://www.typescriptlang.org) (development only) | MIT / Apache-2.0 |
