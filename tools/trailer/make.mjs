// Makes media/lanefall-trailer.mp4 from the live game:
//   1. state.ts  plays an AI-only game to the cycle the trailer is filmed in
//   2. record.mjs films the scenes frame by frame in headless Chrome
//   3. audio.mjs  plays the game's music and sounds in time and records them
//   4. ffmpeg     joins the two
// Needs Google Chrome and ffmpeg. Serves the game itself on :5199 with file watching off,
// so working on the code while it records can't reload the page mid-take.
// `npm run trailer -- sound` starts at a later stage (game, film, sound, encode), reusing what came before.
// For a quick look at the picture alone, with `npm run dev` up:
//   STEP=6 TRAILER_URL=http://127.0.0.1:5173/ node tools/trailer/record.mjs   (ONLY=map,battle films some scenes, captions aside)
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "vite";

const ROOT = new URL("../../", import.meta.url).pathname;
const HERE = new URL("./", import.meta.url).pathname;
const OUT = `${HERE}out/`;
const VIDEO = `${ROOT}media/lanefall-trailer.mp4`;

// Async, so this process keeps serving the game while the stage runs.
function step(name, cmd, args) {
  console.log(`\n── ${name}`);
  return new Promise((resolve, reject) =>
    spawn(cmd, args, { cwd: ROOT, stdio: "inherit" }).on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${name} failed (exit ${code})`)),
    ),
  );
}

const server = await createServer({
  root: `${ROOT}packages/client`,
  configFile: `${ROOT}packages/client/vite.config.ts`,
  logLevel: "warn",
  server: { port: 5199, strictPort: true, hmr: false, watch: null },
});
await server.listen();

const STAGES = ["game", "film", "sound", "encode"];
const first = STAGES.indexOf(process.argv[2] ?? "game");
if (first < 0) throw new Error(`stages are: ${STAGES.join(", ")}`);
const from = (stage) => STAGES.indexOf(stage) >= first;

try {
  if (from("game")) await step("playing the AI game", "npx", ["vite-node", `${HERE}state.ts`]);
  if (from("film")) await step("filming", "node", [`${HERE}record.mjs`]);
  if (from("sound")) await step("recording the sound", "node", [`${HERE}audio.mjs`]);

  const { frames, fps } = JSON.parse(readFileSync(`${OUT}timeline.json`, "utf8"));
  const len = frames / fps;
  mkdirSync(`${ROOT}media`, { recursive: true });
  await step("encoding", "ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-framerate", String(fps), "-i", `${OUT}frames/%05d.jpg`,
    "-i", `${OUT}audio.webm`,
    "-filter_complex",
    `[1:a]aresample=48000,atrim=0:${len},acompressor=threshold=-34dB:ratio=3:attack=15:release=350:makeup=4,` +
      `loudnorm=I=-14:TP=-1.5:LRA=9,afade=t=in:st=0:d=0.8,afade=t=out:st=${len - 2.6}:d=2.6[a]`,
    "-map", "0:v", "-map", "[a]",
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-t", String(len),
    VIDEO,
  ]);
  console.log(`\n${VIDEO} (${len.toFixed(1)}s)`);
} finally {
  await server.close();
}
