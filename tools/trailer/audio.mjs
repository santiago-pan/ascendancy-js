// Pass B: play the game's own music in real time, fire every logged sound at
// its video time, switch to the battle score for the war, and record it all.
import { readFileSync, writeFileSync } from "node:fs";
import { GAME, launch, sleep } from "./cdp.mjs";

const OUT = new URL("./out/", import.meta.url).pathname;
const tl = JSON.parse(readFileSync(`${OUT}timeline.json`, "utf8"));
const frameMs = 1000 / tl.fps;

// Each sound lands on the frame whose step of the clock it happened in; sounds
// from stretches that weren't filmed (loading, other battles) are dropped.
const cues = [];
for (const [vt, kind, arg] of tl.events) {
  const i = tl.frameVt.findIndex((f) => f >= vt);
  if (i < 0 || tl.frameVt[i] - vt > frameMs + 1) continue;
  if (kind === "play") cues.push([i / tl.fps, "play", arg]);
}
// The score: calm under the cluster, the battle score from the war card, calm again for the end card.
cues.push([tl.warAt, "battle", true], [tl.endAt + 0.4, "battle", false]);
cues.sort((a, b) => a[0] - b[0]);
const length = tl.frames / tl.fps;
console.log(`${cues.length} cues over ${length.toFixed(1)}s:`, Object.entries(cues.reduce((m, c) => ((m[c[2]] = (m[c[2]] ?? 0) + 1), m), {})).map((e) => e.join("×")).join(" "));

const { send, run, close } = await launch({ profile: `${OUT}profile-audio`, port: 9335 });
try {
  await send("Page.navigate", { url: GAME });
  await sleep(1500);
  await run(`localStorage.clear(); localStorage.setItem('u4x.settings', JSON.stringify({volume:0.9, music:true, sfx:true, motion:'full', palette:'standard', colonyView:'globe', tutorial:false, tutorialSeen:[]})); true`);
  await send("Page.reload", { ignoreCache: true });
  await sleep(3000);
  const b64 = await run(`(async () => {
    const { sound } = await import('/src/audio/sound.ts');
    sound.unlock();
    const ctx = sound.ctx;
    await ctx.resume();
    const out = ctx.createMediaStreamDestination();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.ratio.value = 8;
    sound.master.connect(limiter).connect(out);
    const rec = new MediaRecorder(out.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const cues = ${JSON.stringify(cues)};
    rec.start(1000);
    const t0 = performance.now();
    for (const [at, kind, arg] of cues) {
      setTimeout(() => { if (kind === 'play') sound.play(arg); else sound.setBattle(arg); }, at * 1000 - (performance.now() - t0));
    }
    await new Promise((r) => setTimeout(r, ${Math.ceil((length + 0.5) * 1000)}));
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    const blob = new Blob(chunks, { type: 'audio/webm' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  })()`, (length + 60) * 1000);
  writeFileSync(`${OUT}audio.webm`, Buffer.from(b64, "base64"));
  console.log("audio bytes:", Buffer.from(b64, "base64").length);
} finally {
  close();
}
