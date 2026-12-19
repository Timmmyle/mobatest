import { audioSettings } from './settings';

export interface ToneOpts {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  /** Absolute AudioContext time. */
  t: number;
  dur: number;
  vol: number;
  attack?: number;
  bus?: 'sfx' | 'music';
}

export interface NoiseOpts {
  t: number;
  dur: number;
  vol: number;
  filter?: BiquadFilterType;
  f0?: number;
  f1?: number;
  q?: number;
  bus?: 'sfx' | 'music';
}

/** Thin WebAudio wrapper: lazily created context (autoplay policy), buses, tone and noise one-shots. */
export class Synth {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private readonly onReady: (() => void)[] = [];

  constructor() {
    audioSettings.onChange(() => this.applyVolumes());
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Call from a user gesture. Creates / resumes the context. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const master = ctx.createGain();
      const sfx = ctx.createGain();
      const music = ctx.createGain();
      // A soft limiter keeps stacked voices from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      sfx.connect(master);
      music.connect(master);
      master.connect(comp).connect(ctx.destination);
      this.master = master;
      this.sfxBus = sfx;
      this.musicBus = music;
      // 1 s of white noise reused by every noise one-shot.
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const cbs = this.onReady.splice(0);
    for (const cb of cbs) cb();
  }

  /** Runs now if the context is available, else after the first unlock. */
  whenReady(cb: () => void): void {
    if (this.ctx) cb();
    else this.onReady.push(cb);
  }

  now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  applyVolumes(): void {
    if (!this.master || !this.sfxBus || !this.musicBus || !this.ctx) return;
    const s = audioSettings.data;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.02);
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.02);
    this.musicBus.gain.setTargetAtTime(s.music * 0.45, t, 0.02);
  }

  tone(o: ToneOpts): void {
    const ctx = this.ctx;
    const bus = o.bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type ?? 'square';
    osc.frequency.setValueAtTime(o.f0, o.t);
    if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), o.t + o.dur);
    const a = Math.min(o.attack ?? 0.004, o.dur / 2);
    g.gain.setValueAtTime(0.0001, o.t);
    g.gain.linearRampToValueAtTime(o.vol, o.t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, o.t + o.dur);
    osc.connect(g).connect(bus);
    osc.start(o.t);
    osc.stop(o.t + o.dur + 0.02);
  }

  noise(o: NoiseOpts): void {
    const ctx = this.ctx;
    const bus = o.bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !bus || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    const f0 = o.f0 ?? 1500;
    f.frequency.setValueAtTime(f0, o.t);
    if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), o.t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol, o.t);
    g.gain.exponentialRampToValueAtTime(0.0001, o.t + o.dur);
    src.connect(f).connect(g).connect(bus);
    src.start(o.t, Math.random() * 0.5);
    src.stop(o.t + o.dur + 0.02);
  }
}
