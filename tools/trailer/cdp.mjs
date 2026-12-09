// A headless Chrome driven over the DevTools protocol, with the page's clock under our control.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

export const W = 1920;
export const H = 1080;
export const FPS = 30;
/** The game, served by make.mjs's own Vite server: it doesn't watch files, so edits can't reload the page mid-take. */
export const GAME = process.env.TRAILER_URL ?? "http://127.0.0.1:5199/";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Replaces the page's clocks and timers with a virtual clock that moves only
 * when the driver says so: every captured frame is exactly 1/FPS apart, however
 * long the frame took to draw.
 */
export const VIRTUAL_CLOCK = `(() => {
  const real = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), now: performance.now.bind(performance), dateNow: Date.now };
  const base = real.dateNow();
  let vt = 0, nextId = 1, rafId = 1;
  const timers = new Map();
  let rafs = new Map();
  performance.now = () => vt;
  Date.now = () => base + vt;
  window.setTimeout = (fn, ms = 0, ...args) => { const id = nextId++; timers.set(id, { at: vt + Math.max(0, Number(ms) || 0), fn, args }); return id; };
  window.setInterval = (fn, ms = 0, ...args) => { const id = nextId++; const every = Math.max(1, Number(ms) || 1); timers.set(id, { at: vt + every, fn, args, every }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = rafId++; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };
  const call = (fn, args) => { try { typeof fn === "function" ? fn(...args) : eval(fn); } catch (e) { console.error(e); } };
  window.__vt = {
    real,
    now: () => vt,
    /** Run every timer due within ms, in order, then one animation frame. */
    advance(ms) {
      const target = vt + ms;
      for (let guard = 0; guard < 10000; guard++) {
        let best = null;
        for (const [id, t] of timers) if (t.at <= target && (!best || t.at < best[1].at)) best = [id, t];
        if (!best) break;
        const [id, t] = best;
        vt = Math.max(vt, t.at);
        if (t.every) t.at += t.every; else timers.delete(id);
        call(t.fn, t.args);
      }
      vt = target;
      const due = rafs;
      rafs = new Map();
      for (const fn of due.values()) call(fn, [vt]);
    },
  };
})();`;

/** Chrome on macOS unless CHROME names another Chrome or Chromium. */
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function launch({ profile, port = 9334 }) {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${W},${H}`,
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--use-angle=metal",
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let ws;
  for (let i = 0; i < 80 && !ws; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch {}
    if (!ws) await sleep(200);
  }
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener("message", (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) for (const l of listeners) l(msg);
  });
  const send = (method, params = {}, timeout = 60_000) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      // Few calls take long: one left unanswered means the page went away.
      const timer = setTimeout(() => {
        pending.delete(n);
        reject(new Error(`${method}: no answer from Chrome in ${timeout / 1000}s (did the page reload?)`));
      }, timeout);
      pending.set(n, (msg) => {
        clearTimeout(timer);
        msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result);
      });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const run = async (expr, timeout) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, timeout);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  listeners.push((msg) => {
    if (msg.method === "Runtime.exceptionThrown") console.log("page error:", msg.params.exceptionDetails.exception?.description?.slice(0, 300));
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error")
      console.log("console.error:", msg.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 300));
  });
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const close = () => {
    try { ws.close(); } catch {}
    chrome.kill("SIGKILL");
  };
  return { send, run, close };
}
