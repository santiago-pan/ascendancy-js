import { getSettings, subscribeSettings } from "../game/settings";

/**
 * Every sound in the game is synthesized here with WebAudio: no recordings, no sample files.
 * Browsers only allow audio after the player has interacted with the page, so nothing starts until then.
 */

export type Sfx =
  | "click"
  | "select"
  | "endTurn"
  | "battle"
  | "research"
  | "colony"
  | "war"
  | "alert"
  | "victory"
  | "defeat"
  | "error";

export type Mood = "calm" | "tense";

const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Chords for the ambient score, as MIDI notes; each plays for one bar of the cycle. */
const PROGRESSIONS: Record<Mood, number[][]> = {
  // D dorian, open voicings.
  calm: [
    [38, 50, 57, 62, 65, 69],
    [36, 48, 55, 60, 64, 67],
    [43, 50, 55, 59, 62, 69],
    [41, 48, 57, 60, 64, 67],
  ],
  // D phrygian, with a flat second for unease.
  tense: [
    [38, 50, 53, 57, 63],
    [39, 51, 55, 58, 62],
    [36, 48, 51, 55, 60],
    [38, 45, 53, 56, 63],
  ],
};

/** Notes the drifting bells pick from, per mood. */
const BELLS: Record<Mood, number[]> = {
  calm: [74, 76, 77, 79, 81, 84, 86, 88],
  tense: [74, 75, 77, 79, 80, 82, 86, 87],
};

const BAR = 11; // seconds per chord

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private mood: Mood = "calm";
  private bar = 0;
  private nextBarAt = 0;
  private nextBellAt = 0;
  private timer: number | null = null;

  constructor() {
    subscribeSettings(() => this.applySettings());
  }

  /** Called on the first gesture; safe to call again. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    this.master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    this.master.connect(limiter).connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 4.5, 2.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverb.connect(wet).connect(this.master);
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.applySettings(true);
    this.timer = window.setInterval(() => this.tick(), 500);
    this.tick();
  }

  setMood(mood: Mood): void {
    this.mood = mood;
  }

  play(name: Sfx): void {
    const ctx = this.ctx;
    const s = getSettings();
    if (!ctx || !s.sfx || s.volume <= 0) return;
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case "click":
        this.tone(t, 1250, 0.035, { type: "sine", gain: 0.12, slide: 800 });
        break;
      case "select":
        this.tone(t, 660, 0.07, { type: "triangle", gain: 0.12 });
        this.tone(t + 0.06, 990, 0.1, { type: "triangle", gain: 0.1 });
        break;
      case "endTurn":
        this.sweep(t, 0.9, 300, 3200, 0.18);
        this.tone(t, midi(50), 1.2, { type: "sine", gain: 0.16, attack: 0.05 });
        this.tone(t + 0.12, midi(57), 1.1, { type: "sine", gain: 0.1, attack: 0.05 });
        break;
      case "battle":
        for (let i = 0; i < 5; i++) {
          const at = t + i * 0.13 + Math.random() * 0.05;
          this.tone(at, 1400 - i * 90, 0.16, { type: "sawtooth", gain: 0.07, slide: 180, filter: 2400 });
        }
        this.burst(t + 0.35, 0.7, 500, 0.35);
        this.burst(t + 0.75, 0.5, 350, 0.25);
        break;
      case "research":
        [72, 76, 79, 84].forEach((n, i) => this.bell(t + i * 0.11, midi(n), 0.13, 1.4));
        break;
      case "colony":
        [60, 64, 67, 72].forEach((n) => this.tone(t, midi(n), 1.6, { type: "triangle", gain: 0.07, attack: 0.25, verb: true }));
        this.bell(t + 0.3, midi(79), 0.1, 1.8);
        break;
      case "war":
        this.burst(t, 0.9, 140, 0.55);
        this.tone(t, midi(38), 1.4, { type: "sawtooth", gain: 0.12, filter: 600, attack: 0.02 });
        this.tone(t, midi(39), 1.4, { type: "sawtooth", gain: 0.1, filter: 600, attack: 0.02 });
        this.tone(t + 0.45, midi(50), 1.0, { type: "sawtooth", gain: 0.08, filter: 900 });
        break;
      case "alert":
        this.bell(t, midi(81), 0.12, 0.9);
        this.bell(t + 0.16, midi(76), 0.1, 1.1);
        break;
      case "victory":
        [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.bell(t + i * 0.12, midi(n), 0.12, 2.2));
        [48, 55, 60, 64].forEach((n) => this.tone(t + 0.8, midi(n), 3, { type: "triangle", gain: 0.07, attack: 0.4, verb: true }));
        break;
      case "defeat":
        [69, 65, 62, 57].forEach((n, i) => this.tone(t + i * 0.35, midi(n), 1.2, { type: "triangle", gain: 0.1, attack: 0.05, verb: true }));
        this.tone(t + 1.4, midi(38), 3, { type: "sawtooth", gain: 0.07, filter: 500, attack: 0.3 });
        break;
      case "error":
        this.tone(t, 140, 0.16, { type: "square", gain: 0.06, filter: 900 });
        this.tone(t + 0.09, 120, 0.18, { type: "square", gain: 0.06, filter: 900 });
        break;
    }
  }

  private applySettings(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = getSettings();
    const when = ctx.currentTime + (immediate ? 0 : 0.05);
    this.master.gain.setTargetAtTime(s.volume, when, immediate ? 0.001 : 0.08);
    this.musicBus.gain.setTargetAtTime(s.music ? 0.32 : 0, when, s.music ? 1.5 : 0.4);
    this.sfxBus.gain.setTargetAtTime(1, when, 0.01);
    if (s.music && this.nextBarAt < ctx.currentTime) this.nextBarAt = ctx.currentTime + 0.1;
  }

  /** Keeps the score scheduled a couple of seconds ahead. */
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const s = getSettings();
    if (!s.music || s.volume <= 0) return;
    const now = ctx.currentTime;
    if (this.nextBarAt < now + 2) {
      const at = Math.max(this.nextBarAt, now + 0.05);
      const chords = PROGRESSIONS[this.mood];
      this.pad(at, chords[this.bar % chords.length]!, BAR + 4);
      this.bar++;
      this.nextBarAt = at + BAR;
    }
    if (this.nextBellAt < now + 2) {
      const at = Math.max(this.nextBellAt, now + 0.05);
      const notes = BELLS[this.mood];
      const n = notes[Math.floor(Math.random() * notes.length)]!;
      this.bell(at, midi(n), 0.035, 3.5, this.musicBus);
      if (Math.random() < 0.4) this.bell(at + 0.4 + Math.random() * 0.6, midi(n - 5), 0.025, 3.5, this.musicBus);
      this.nextBellAt = at + 2.5 + Math.random() * 5;
    }
  }

  /** A slow, filtered chord of detuned saws. */
  private pad(at: number, notes: number[], length: number): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(380, at);
    filter.frequency.linearRampToValueAtTime(900 + Math.random() * 500, at + length * 0.5);
    filter.frequency.linearRampToValueAtTime(420, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.06, at + 4);
    env.gain.setValueAtTime(0.06, at + length - 4.5);
    env.gain.linearRampToValueAtTime(0, at + length);
    filter.connect(env).connect(this.musicBus);
    for (const n of notes) {
      for (const detune of [-7, 6]) {
        const osc = ctx.createOscillator();
        osc.type = n < 45 ? "triangle" : "sawtooth";
        osc.frequency.value = midi(n);
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.value = n < 45 ? 0.9 : 0.35;
        osc.connect(g).connect(filter);
        osc.start(at);
        osc.stop(at + length + 0.1);
      }
    }
  }

  private tone(
    at: number,
    freq: number,
    length: number,
    o: { type: OscillatorType; gain: number; slide?: number; filter?: number; attack?: number; verb?: boolean },
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(freq, at);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, at + length);
    const env = ctx.createGain();
    const attack = o.attack ?? 0.005;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(o.gain, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let node: AudioNode = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = o.filter;
      node = node.connect(f);
    }
    node.connect(env).connect(this.sfxBus);
    if (o.verb) env.connect(this.reverb);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  /** A struck metal tone: a sine with an inharmonic partial. */
  private bell(at: number, freq: number, gain: number, length: number, bus: AudioNode = this.sfxBus): void {
    const ctx = this.ctx!;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(gain, at + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    env.connect(bus);
    env.connect(this.reverb);
    for (const [ratio, level] of [
      [1, 1],
      [2.76, 0.3],
      [5.4, 0.12],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(env);
      osc.start(at);
      osc.stop(at + length + 0.05);
    }
  }

  /** Filtered noise whose pitch rises: a whoosh. */
  private sweep(at: number, length: number, from: number, to: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 3;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(gain, at + length * 0.6);
    env.gain.linearRampToValueAtTime(0, at + length);
    src.connect(f).connect(env).connect(this.sfxBus);
    src.start(at);
    src.stop(at + length);
  }

  /** A low noise thump: an explosion or a drum. */
  private burst(at: number, length: number, cutoff: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(cutoff * 3, at);
    f.frequency.exponentialRampToValueAtTime(cutoff * 0.3, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(env).connect(this.sfxBus);
    env.connect(this.reverb);
    src.start(at);
    src.stop(at + length);
  }
}

/** A short reverb tail of decaying noise. */
function impulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
  }
  return buffer;
}

export const sound = new SoundEngine();

/** Starts audio on the first gesture and gives every enabled button a click, unless it asks for silence or its own sound. */
export function installSound(): () => void {
  const unlock = () => sound.unlock();
  const onClick = (e: MouseEvent) => {
    const button = (e.target as Element | null)?.closest?.("button");
    if (!button || button.disabled) return;
    const cue = button.getAttribute("data-sfx");
    if (cue === "none") return;
    sound.play((cue as Sfx | null) ?? "click");
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  document.addEventListener("click", onClick, true);
  return () => {
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
    document.removeEventListener("click", onClick, true);
  };
}
