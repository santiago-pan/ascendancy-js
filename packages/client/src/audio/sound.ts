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
  | "error"
  // Battle
  | "battleStart"
  | "laser"
  | "ion"
  | "plasma"
  | "beam"
  | "cannon"
  | "hitHull"
  | "hitShield"
  | "explosion"
  | "silenced";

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

/** The battle score: D minor at 132 beats a minute, a chord every two bars. */
const BATTLE_CHORDS = [
  [38, 50, 57, 62, 65],
  [34, 46, 53, 58, 62],
  [36, 48, 55, 60, 64],
  [33, 45, 52, 57, 61],
];
const EIGHTH = 60 / 132 / 2;
/** Bass ostinato over each chord's root, an eighth at a time. */
const OSTINATO = [0, 0, 12, 0, 0, 7, 0, 12, 0, 0, 12, 0, 10, 7, 3, 7];
/** Where the drums fall in the chord's sixteen eighths. */
const KICKS = new Set([0, 3, 6, 8, 11, 14]);
const SNARES = new Set([4, 12]);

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
  /** The score plays through this, so a change of score can fade the old one out. */
  private scoreBus!: GainNode;
  private battle = false;
  private nextStepAt = 0;
  private step = 0;
  private lastPlayed = new Map<Sfx, number>();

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
    this.scoreBus = ctx.createGain();
    this.scoreBus.connect(this.musicBus);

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

  /** Switch to the battle score and back. The old score fades out and the new one starts at once. */
  setBattle(on: boolean): void {
    if (on === this.battle) return;
    this.battle = on;
    const ctx = this.ctx;
    if (!ctx) return;
    const old = this.scoreBus;
    old.gain.setTargetAtTime(0, ctx.currentTime, 0.35);
    window.setTimeout(() => old.disconnect(), 4000);
    this.scoreBus = ctx.createGain();
    this.scoreBus.connect(this.musicBus);
    this.bar = 0;
    this.step = 0;
    this.nextBarAt = ctx.currentTime + 0.05;
    this.nextStepAt = ctx.currentTime + 0.05;
    this.nextBellAt = ctx.currentTime + 3;
    this.tick();
  }

  play(name: Sfx): void {
    const ctx = this.ctx;
    const s = getSettings();
    if (!ctx || !s.sfx || s.volume <= 0) return;
    const t = ctx.currentTime + 0.01;
    // A volley fires many guns at once: don't stack the same sound on itself.
    const last = this.lastPlayed.get(name) ?? -1;
    if (t - last < 0.045) return;
    this.lastPlayed.set(name, t);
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
      case "battleStart":
        // A low horn call over a drum roll.
        for (let i = 0; i < 6; i++) this.burst(t + i * 0.07, 0.25, 160, 0.12 + i * 0.03);
        this.tone(t + 0.4, midi(38), 1.6, { type: "sawtooth", gain: 0.12, filter: 800, attack: 0.08, verb: true });
        this.tone(t + 0.4, midi(45), 1.6, { type: "sawtooth", gain: 0.08, filter: 900, attack: 0.08, verb: true });
        this.tone(t + 0.85, midi(50), 1.4, { type: "sawtooth", gain: 0.09, filter: 1200, attack: 0.05, verb: true });
        break;
      case "laser":
        this.tone(t, 1900 + Math.random() * 300, 0.13, { type: "sawtooth", gain: 0.05, slide: 260, filter: 4200 });
        this.tone(t, 950, 0.09, { type: "square", gain: 0.025, slide: 180, filter: 3000 });
        break;
      case "ion":
        for (let i = 0; i < 4; i++) this.crackle(t + i * 0.035 + Math.random() * 0.02, 0.05, 2500 + Math.random() * 2500, 0.07);
        this.tone(t, 2600, 0.22, { type: "sine", gain: 0.035, slide: 900 });
        break;
      case "plasma":
        this.tone(t, 260, 0.42, { type: "sine", gain: 0.13, slide: 55 });
        this.tone(t, 520, 0.25, { type: "sawtooth", gain: 0.03, slide: 120, filter: 1400 });
        this.burst(t, 0.3, 700, 0.12);
        break;
      case "beam":
        this.tone(t, 180, 0.7, { type: "sawtooth", gain: 0.05, filter: 1800, attack: 0.04 });
        this.tone(t, 181.7, 0.7, { type: "sawtooth", gain: 0.05, filter: 1800, attack: 0.04 });
        this.tone(t, 1440, 0.6, { type: "sine", gain: 0.03, slide: 1700, attack: 0.03 });
        this.sweep(t, 0.6, 600, 4000, 0.06);
        break;
      case "cannon":
        this.burst(t, 0.45, 320, 0.3);
        this.tone(t, 110, 0.4, { type: "sine", gain: 0.16, slide: 38 });
        break;
      case "hitHull":
        this.burst(t, 0.22, 1100, 0.16);
        this.tone(t, 330 + Math.random() * 80, 0.25, { type: "triangle", gain: 0.05, slide: 140 });
        break;
      case "hitShield":
        this.tone(t, 1300, 0.3, { type: "sine", gain: 0.05, slide: 2300 });
        this.bell(t, 2200 + Math.random() * 400, 0.025, 0.6);
        break;
      case "explosion":
        this.burst(t, 1.3, 260, 0.55);
        this.burst(t + 0.12, 0.9, 900, 0.18);
        this.tone(t, 70, 1.2, { type: "sine", gain: 0.25, slide: 26 });
        for (let i = 0; i < 5; i++) this.crackle(t + 0.2 + i * 0.09 + Math.random() * 0.05, 0.08, 900 + Math.random() * 1500, 0.08);
        break;
      case "silenced":
        this.burst(t, 0.9, 200, 0.35);
        this.tone(t + 0.1, 220, 1.0, { type: "sawtooth", gain: 0.05, slide: 60, filter: 900 });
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
    if (this.battle) {
      this.battleScore(now);
      return;
    }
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
      this.bell(at, midi(n), 0.035, 3.5, this.scoreBus);
      if (Math.random() < 0.4) this.bell(at + 0.4 + Math.random() * 0.6, midi(n - 5), 0.025, 3.5, this.scoreBus);
      this.nextBellAt = at + 2.5 + Math.random() * 5;
    }
  }

  /** Keeps the battle score scheduled an eighth at a time, a little ahead. */
  private battleScore(now: number): void {
    while (this.nextStepAt < now + 1.2) {
      const at = Math.max(this.nextStepAt, now + 0.02);
      const e = this.step % 16;
      const chord = BATTLE_CHORDS[Math.floor(this.step / 16) % BATTLE_CHORDS.length]!;
      if (e === 0) {
        this.pad(at, chord, 16 * EIGHTH + 1.2, 0.045, 1.2);
        this.stab(at, chord.slice(1).map((n) => n + 12));
      }
      if (KICKS.has(e)) this.drum(at, e === 0 ? 0.5 : 0.36);
      if (SNARES.has(e)) this.snare(at);
      if (e % 2 === 1) this.hat(at);
      this.bassNote(at, midi(chord[0]! + OSTINATO[e]!));
      this.step++;
      this.nextStepAt = at + EIGHTH;
    }
  }

  private drum(at: number, gain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(120, at);
    osc.frequency.exponentialRampToValueAtTime(42, at + 0.3);
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    osc.connect(env).connect(this.scoreBus);
    osc.start(at);
    osc.stop(at + 0.5);
    this.noiseHit(at, 0.12, "lowpass", 400, gain * 0.5);
  }

  private snare(at: number): void {
    this.noiseHit(at, 0.18, "bandpass", 1800, 0.22);
  }

  private hat(at: number): void {
    this.noiseHit(at, 0.04, "highpass", 7000, 0.05);
  }

  private bassNote(at: number, freq: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(900, at);
    f.frequency.exponentialRampToValueAtTime(220, at + EIGHTH);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.12, at + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, at + EIGHTH * 0.95);
    osc.connect(f).connect(env).connect(this.scoreBus);
    osc.start(at);
    osc.stop(at + EIGHTH);
  }

  /** A brassy chord with a bright attack. */
  private stab(at: number, notes: number[]): void {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(2600, at);
    f.frequency.exponentialRampToValueAtTime(500, at + 0.6);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(0.05, at + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    f.connect(env).connect(this.scoreBus);
    for (const n of notes) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = midi(n);
      osc.connect(f);
      osc.start(at);
      osc.stop(at + 1);
    }
  }

  private noiseHit(at: number, length: number, type: BiquadFilterType, freq: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(env).connect(this.scoreBus);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length);
  }

  /** A short bandpassed noise snap: electric crackle. */
  private crackle(at: number, length: number, freq: number, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 6;
    f.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(env).connect(this.sfxBus);
    src.start(at, Math.random() * 0.5);
    src.stop(at + length);
  }

  /** A slow, filtered chord of detuned saws. */
  private pad(at: number, notes: number[], length: number, level = 0.06, fade = 4): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(380, at);
    filter.frequency.linearRampToValueAtTime(900 + Math.random() * 500, at + length * 0.5);
    filter.frequency.linearRampToValueAtTime(420, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + fade);
    env.gain.setValueAtTime(level, at + length - fade - 0.5);
    env.gain.linearRampToValueAtTime(0, at + length);
    filter.connect(env).connect(this.scoreBus);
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
