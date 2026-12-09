// Pass A: play the trailer's scenes under a virtual clock and save every frame,
// plus a log of every sound the game asked for, with the video time it falls at.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { FPS, GAME, VIRTUAL_CLOCK, launch, sleep } from "./cdp.mjs";

const OUT = new URL("./out/", import.meta.url).pathname;
const ROOT = new URL("../../", import.meta.url).pathname;
const frames = `${OUT}frames`;
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames, { recursive: true });
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null; // preview some scenes only
const STEP = Number(process.env.STEP ?? 1); // keep every Nth frame, for quick previews

const SIM = `/@fs${ROOT}packages/sim/src/index.ts`;
const HOME = 31; // Coreth

const { send, run, close } = await launch({ profile: `${OUT}profile` });
const flush = () => run(`new Promise(r => __vt.real.setTimeout(() => __vt.real.setTimeout(r, 0), 0))`);
/** Let the game run without recording it. */
const idle = async (seconds) => {
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    await run(`__vt.advance(${1000 / FPS}); true`);
    await flush();
  }
};
const key = (k, extra = {}) => run(`window.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: k, ...extra })})); true`);
const click = (selector, text) =>
  run(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => ${text ? `e.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!el) return false; el.click(); return true; })()`);

// ---------- the overlay: black, title cards and captions, drawn by the driver ----------
const OVERLAY = `(() => {
  const css = document.createElement('style');
  css.textContent = \`
    #tr { position: fixed; inset: 0; z-index: 100000; pointer-events: none; font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif; }
    #tr > div, #tr-layers > div { position: absolute; inset: 0; }
    #tr-vig { background: radial-gradient(ellipse at center, transparent 58%, rgba(0,0,0,0.5)); }
    #tr-black { background: #000; }
    .tr-card { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: #eef3ff; }
    .tr-card .line { font-size: 62px; font-weight: 300; letter-spacing: 0.02em; text-shadow: 0 2px 40px rgba(0,0,0,0.9), 0 0 2px #000; }
    .tr-card .logo { font-size: 156px; font-weight: 800; letter-spacing: 0.34em; margin-right: -0.34em; line-height: 1;
      background: linear-gradient(180deg, #ffffff 20%, #9cc2ff 100%); -webkit-background-clip: text; color: transparent;
      filter: drop-shadow(0 0 28px rgba(120, 170, 255, 0.55)); }
    .tr-card .sub { margin-top: 26px; font-size: 25px; font-weight: 500; letter-spacing: 0.42em; margin-right: -0.42em; text-transform: uppercase; color: #a9c8ff; text-shadow: 0 0 12px #000; }
    .tr-card .url { margin-top: 44px; font-size: 30px; font-weight: 600; letter-spacing: 0.04em; color: #fff; padding: 14px 30px; border: 1px solid rgba(169, 200, 255, 0.5); border-radius: 999px; background: rgba(20, 34, 66, 0.6); }
    .tr-cap { display: flex; flex-direction: column; justify-content: flex-start; padding: 132px 0 0 96px;
      background: linear-gradient(90deg, rgba(2,4,12,0.78) 0%, rgba(2,4,12,0.5) 28%, transparent 52%); }
    .tr-cap.low { justify-content: flex-end; padding: 0 0 150px 96px; background: linear-gradient(0deg, rgba(3,4,10,0.85), transparent 45%); }
    .tr-cap .bar { width: 84px; height: 5px; border-radius: 3px; background: linear-gradient(90deg, #7fb0ff, #c08cff); margin-bottom: 22px; }
    .tr-cap .text { font-size: 64px; font-weight: 700; letter-spacing: -0.01em; color: #fff; text-shadow: 0 2px 24px rgba(0,0,0,0.8); }
    .tr-cap .small { margin-top: 12px; max-width: 760px; font-size: 26px; line-height: 1.35; color: #c9d8f7; text-shadow: 0 1px 10px #000; }
    body.tr-clean .app > :not(.viewport) { opacity: 0 !important; }
    body.tr-clean .star-label, body.tr-clean .fleet-label { opacity: 0 !important; }
  \`;
  document.head.append(css);
  const root = document.createElement('div');
  root.id = 'tr';
  root.innerHTML = '<div id="tr-vig"></div><div id="tr-black"></div><div id="tr-layers"></div>';
  document.body.append(root);
  const layers = root.querySelector('#tr-layers');
  const black = root.querySelector('#tr-black');
  const made = new Map();
  window.__tr = {
    /** items: [{id, html, cls, o, y}], black: 0..1 */
    render(items, b) {
      black.style.opacity = b;
      const seen = new Set();
      for (const it of items) {
        seen.add(it.id);
        let el = made.get(it.id);
        if (!el) { el = document.createElement('div'); el.className = it.cls; el.innerHTML = it.html; layers.append(el); made.set(it.id, el); }
        el.style.opacity = it.o;
        el.style.transform = 'translateY(' + (it.y || 0) + 'px)';
      }
      for (const [id, el] of made) if (!seen.has(id)) { el.remove(); made.delete(id); }
    },
  };
})(); true`;

// Overlay timeline, in video seconds: [from, to, fade in, fade out, kind, content]
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const items = [];
const black = []; // [from, to, fadeIn, fadeOut]
const card = (from, to, html, fi = 0.6, fo = 0.6) => items.push({ from, to, fi, fo, cls: "tr-card", html, slide: 0 });
/** A caption top left, or along the bottom with `low` where the top of the screen is the point. */
const caption = (from, to, text, small, low = false) =>
  items.push({ from, to, fi: 0.5, fo: 0.5, cls: low ? "tr-cap low" : "tr-cap", slide: 18, html: `<div class="bar"></div><div class="text">${text}</div><div class="small">${small}</div>` });
function overlayAt(T) {
  const list = items
    .map((it, i) => {
      if (T < it.from || T > it.to) return null;
      const o = Math.min(ease((T - it.from) / it.fi), ease((it.to - T) / it.fo));
      return { id: `i${i}`, cls: it.cls, html: it.html, o, y: (1 - o) * it.slide };
    })
    .filter(Boolean);
  let b = 0;
  for (const [from, to, fi, fo] of black) {
    if (T < from || T > to) continue;
    b = Math.max(b, Math.min(fi === 0 ? 1 : ease((T - from) / fi), fo === 0 ? 1 : ease((to - T) / fo)));
  }
  return { list, b };
}

// ---------- recording ----------
let frame = 0; // video frames written
const frameVt = []; // the page's clock at each frame
async function shoot(seconds, perFrame = () => "") {
  const n = Math.round(seconds * FPS);
  for (let i = 0; i < n; i++) {
    const T = frame / FPS;
    const { list, b } = overlayAt(T);
    const vt = await run(`${perFrame(i / n, i, T)}; __vt.advance(${1000 / FPS}); __tr.render(${JSON.stringify(list)}, ${b}); __vt.now()`);
    await flush();
    frameVt.push(vt);
    if (frame % STEP === 0) {
      const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 94, optimizeForSpeed: false });
      writeFileSync(`${frames}/${String(frame / STEP).padStart(5, "0")}.jpg`, Buffer.from(data, "base64"));
    }
    frame++;
    if (frame % 150 === 0) console.log(`  ${(frame / FPS).toFixed(1)}s`);
  }
}
const want = (name) => !ONLY || ONLY.includes(name);

try {
  // Settings: silent here (the sound is recorded in pass B), no tips, full motion.
  await send("Page.navigate", { url: GAME });
  await sleep(1500);
  await run(`localStorage.clear(); localStorage.setItem('u4x.settings', JSON.stringify({volume:0, music:false, sfx:false, motion:'full', palette:'standard', colonyView:'globe', tutorial:false, tutorialSeen:[]})); true`);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: VIRTUAL_CLOCK });
  await send("Page.navigate", { url: `${GAME}#seed=lanefall&size=medium&empires=4&species=lithari` });
  await sleep(400);
  await send("Page.reload", { ignoreCache: true });
  await sleep(4000);
  await idle(0.3);
  await run(OVERLAY);

  // The mid-game cluster, with a few fleets of the player's at home for the system shot.
  const state = readFileSync(`${OUT}state.json`, "utf8");
  await run(`(async () => {
    const sim = await import('${SIM}');
    const g = JSON.parse(${JSON.stringify(state)});
    const me = g.empires[0];
    const d = (name) => me.designs.find((x) => x.name === name).id;
    const settler = me.designs.find((x) => x.parts.includes('colony_pod')).id;
    const planets = g.galaxy.systems[${HOME}].planetIds.filter((p) => p !== me.homePlanetId);
    sim.spawnFleet(g, me, ${HOME}, [d('Cruiser'), d('Frigate Mk 4'), d('Frigate Mk 4'), d('Frigate Mk 4')], me.homePlanetId);
    sim.spawnFleet(g, me, ${HOME}, [d('Lander Mk 3'), d('Lander Mk 3')], planets[0]);
    sim.spawnFleet(g, me, ${HOME}, [settler], planets[1]);
    __game.set(g);
    // Record every sound the game asks for, at the page's clock.
    const { sound } = await import('/src/audio/sound.ts');
    window.__ev = [];
    for (const k of ['play', 'setBattle', 'setMood']) {
      const o = sound[k].bind(sound);
      sound[k] = (...a) => { __ev.push([__vt.now(), k, ...a]); return o(...a); };
    }
    return true;
  })()`);
  await idle(1);

  // ---- A + B + C: the cluster ----
  card(0.7, 3.0, `<div class="line">The gates have gone dark.</div>`, 0.7, 0.5);
  card(2.8, 5.1, `<div class="line">The lanes are open.</div>`, 0.5, 0.6);
  card(5.1, 9.0, `<div class="logo">LANEFALL</div><div class="sub">A turn-based space strategy game</div>`, 0.8, 0.7);
  caption(9.6, 15.2, "Rule a cluster of stars", "Four peoples. Forty-eight suns. Wars, treaties and a gate that could end it all.");
  black.push([0, 1.2, 0, 1.2]);
  if (want("map")) {
    await run(`document.body.classList.add('tr-clean'); const v = __starmap; v.controls.autoRotateSpeed = 0.75; window.__d0 = v.camera.position.distanceTo(v.controls.target); true`);
    const dist = (from, to) => (t) =>
      `(() => { const v = __starmap; const d = __d0 * (${from} + (${to} - ${from}) * ${t}); const dir = v.camera.position.clone().sub(v.controls.target).normalize(); v.camera.position.copy(v.controls.target).addScaledVector(dir, d); })()`;
    await shoot(9.0, dist(1.35, 1.0));
    await run(`document.body.classList.remove('tr-clean'); true`);
    await shoot(6.5, dist(1.0, 0.82));
  }

  // ---- D: the home system, fleets in orbit ----
  caption(16.1, 23.3, "Every ship counts", "Warships are costly, slow to build and hard to kill. Lose one and you'll feel it.");
  if (want("system")) {
    await click(".legend button", "Your Empire");
    await idle(0.2);
    await run(`document.activeElement && document.activeElement.blur(); true`);
    await key("Enter");
    await idle(1.2);
    await run(`(() => { const v = __system; v.controls.minDistance = 0.2; window.__wide = v.camera.position.clone(); window.__lead = [...v.fleets.values()].find((x) => x.fleet.name.startsWith('Cruiser')); return true; })()`);
    await shoot(8.0, (t) => {
      const s = Math.max(0, Math.min(1, (t - 0.18) / 0.62));
      return `(() => { const v = __system; const s = ${s} * ${s} * (3 - 2 * ${s}); const p = __lead.root.position;
        const wide = __wide.clone().multiplyScalar(1.05 - 0.12 * ${t});
        const close = p.clone().add(new p.constructor(0.95, 0.42, 1.05));
        v.camera.position.copy(wide.lerp(close, s));
        v.controls.target.copy(new p.constructor(0, 0, 0).lerp(p, s)); })()`;
    });
    await key("Escape");
    await idle(0.6);
  }

  // ---- E: the homeworld's colony screen ----
  caption(24.1, 29.8, "Build worlds that matter", "Farms, forges, shipyards and shields, tile by tile. Your planets are your power.");
  if (want("colony")) {
    await click(".legend button", "Manage homeworld");
    await idle(1.5);
    await shoot(6.5);
    await key("Escape");
    await idle(0.5);
  }

  // ---- F: research ----
  caption(30.6, 34.8, "Research 46 technologies", "From the first lane drive to planetary shields and the keystone gate.");
  if (want("research")) {
    await key("r");
    await idle(1.0);
    await run(`(() => { const t = document.querySelector('.tech-tree'); t.scrollLeft = 0; window.__span = t.scrollWidth - t.clientWidth; return true; })()`);
    await shoot(5.0, (t) => `document.querySelector('.tech-tree').scrollLeft = __span * ${(t * t * (3 - 2 * t)) * 0.75}`);
    await key("Escape");
    await idle(0.5);
  }

  // ---- G: the ship designer ----
  caption(35.6, 39.8, "Design your own warships", "Hulls, drives, guns, shields and armour, slot by slot.", true);
  if (want("designer")) {
    await key("d");
    await idle(0.6);
    await run(`(() => { const b = [...document.querySelectorAll('.designer-list button')].find((e) => e.textContent.trim().startsWith('Cruiser')); b && b.click(); return !!b; })()`);
    await idle(0.8);
    await shoot(5.0);
    await key("Escape");
    await idle(0.5);
  }

  // ---- H + I: war ----
  const warAt = frame / FPS;
  black.push([warAt, warAt + 2.9, 0.35, 0.55]);
  card(warAt + 0.35, warAt + 2.6, `<div class="line">Then take them to war.</div>`, 0.4, 0.4);
  if (want("battle")) {
    // An enemy raiding party appears at Coreth; ending the cycle starts the battle.
    await run(`(async () => {
      const sim = await import('${SIM}');
      const g = structuredClone(__game.get());
      const foe = g.empires[2];
      const add = (name, hull, parts) => { const d = { id: g.nextId++, name, hull, parts }; foe.designs.push(d); return d.id; };
      const reaver = add('Reaver', 'hull_medium', ['plasma_lance', 'pulse_laser', 'ion_cannon', 'deflector', 'armor_plate']);
      const dart = add('Dart', 'hull_small', ['pulse_laser', 'pulse_laser']);
      const raiders = sim.spawnFleet(g, foe, ${HOME}, [reaver, reaver, dart, dart, dart]);
      // Worn from the lanes: they'll break inside a few rounds.
      for (const s of raiders.ships) s.damage = s.design === reaver ? 134 : 28;
      __game.set(g);
      return true;
    })()`);
    await idle(0.4);
    await key("Enter", { shiftKey: true });
    // Other battles this cycle play out off camera; ours is at Coreth.
    for (let i = 0; i < 400; i++) {
      await idle(0.2);
      const where = await run(`(() => { const s = document.querySelector('.battle-screen'); if (!s) return 'none'; const top = s.querySelector('.battle-top')?.innerText ?? ''; return top.includes('Coreth') ? 'ours' : 'other'; })()`);
      if (where === "ours") break;
      if (where === "other") {
        await click(".battle-bar button", "Auto-resolve");
        for (let j = 0; j < 80 && !(await run(`!!document.querySelector('.battle-result')`)); j++) { await key(" "); await idle(0.3); }
        await key("Enter");
      }
    }
    await idle(1.0);
    await run(`(() => { const c = __battle.controls; c.autoRotate = true; c.autoRotateSpeed = -0.55; __battle.camera.position.multiplyScalar(0.82); return true; })()`);
    await shoot(2.9);
    const battleAt = frame / FPS;
    caption(battleAt + 0.4, battleAt + 6.2, "Command every shot", "A target for every gun, or let your captains fight it out.");
    caption(battleAt + 9.0, battleAt + 14.6, "Lasers. Ion. Plasma. Beams.", "Strip their shields, pierce their armour, or slip their fire.");
    await shoot(2.6);
    // Fire, watch the round, plan briefly, fire again: until the battle is won or time runs out.
    const fire = `(() => { const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Fire') && !e.disabled); if (b) { b.click(); return true; } return false; })()`;
    let rounds = 0;
    while (frame / FPS < battleAt + 22) {
      const fired = await run(fire);
      if (fired) rounds++;
      await shoot(fired ? 0.5 : 0.25);
      if (await run(`!!document.querySelector('.battle-result')`)) {
        await shoot(2.6);
        break;
      }
      // Planning again: a beat with the aim lines showing before the next volley.
      if (await run(`!![...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Fire') && !e.disabled)`)) await shoot(0.9);
    }
    console.log("rounds fired:", rounds);
  }

  // ---- J: the end card ----
  const endAt = frame / FPS;
  black.push([endAt, endAt + 9, 0.7, 0]);
  card(endAt + 0.9, endAt + 8.4, `<div class="logo">LANEFALL</div><div class="sub">Play free in your browser</div><div class="url">santiago-pan.github.io/lanefall</div>`, 0.9, 1.2);
  await shoot(9.0);

  const events = await run(`__ev`);
  writeFileSync(`${OUT}timeline.json`, JSON.stringify({ fps: FPS, frames: frame, frameVt, events, warAt, endAt }, null, 0));
  console.log(`done: ${frame} frames (${(frame / FPS).toFixed(1)}s), ${events.length} sound events; war at ${warAt.toFixed(1)}s, end card at ${endAt.toFixed(1)}s`);
} finally {
  close();
}
