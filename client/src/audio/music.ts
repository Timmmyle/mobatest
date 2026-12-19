import { midiToFreq, noteToMidi } from './limiter';
import type { Synth } from './synth';

export type TrackName = 'menu' | 'battle';

interface Step { lead?: number; bass?: number; drum?: 'k' | 's' | 'h' }

interface Song {
  bpm: number;
  /** Chords as [root, third, fifth] midi, one per bar. */
  chords: number[][];
  step(bar: number, i: number, chord: number[]): Step;
}

const N = noteToMidi;
const triad = (root: string, minor: boolean): number[] => {
  const r = N(root);
  return [r, r + (minor ? 3 : 4), r + 7];
};

const SONGS: Record<TrackName, Song> = {
  // Calm arpeggio over Am - F - C - G.
  menu: {
    bpm: 92,
    chords: [triad('A3', true), triad('F3', false), triad('C4', false), triad('G3', false)],
    step: (_bar, i, c) => {
      const out: Step = {};
      if (i % 2 === 0) out.lead = c[[0, 1, 2, 1, 0, 2, 1, 2][(i / 2) % 8]!]! + 12;
      if (i % 8 === 0) out.bass = c[0]! - 12;
      if (i % 8 === 4) out.bass = c[2]! - 12;
      if (i % 16 === 0) out.drum = 'k';
      return out;
    },
  },
  // Driving minor loop Am - G - F - E.
  battle: {
    bpm: 144,
    chords: [triad('A3', true), triad('G3', false), triad('F3', false), triad('E3', true)],
    step: (bar, i, c) => {
      const out: Step = {};
      if (i % 2 === 0) out.lead = c[[0, 2, 1, 2, 0, 1, 2, 1][(i / 2) % 8]!]! + (bar % 2 === 0 ? 12 : 24);
      if (i % 2 === 0 || i % 4 === 3) out.bass = c[0]! - 12;
      if (i % 8 === 0) out.drum = 'k';
      else if (i % 8 === 4) out.drum = 's';
      else if (i % 2 === 0) out.drum = 'h';
      return out;
    },
  },
};

/** Look-ahead step sequencer: schedules a few notes ahead on a coarse timer, so it costs almost nothing. */
export class MusicPlayer {
  private track: TrackName | null = null;
  private timer: number | null = null;
  private stepIdx = 0;
  private nextTime = 0;

  constructor(private readonly synth: Synth) {}

  get current(): TrackName | null {
    return this.track;
  }

  play(track: TrackName | null): void {
    if (this.track === track) return;
    this.stopTimer();
    this.track = track;
    if (!track) return;
    this.synth.whenReady(() => {
      if (this.track !== track) return;
      this.stepIdx = 0;
      this.nextTime = this.synth.now() + 0.08;
      this.timer = window.setInterval(() => this.pump(), 90);
      this.pump();
    });
  }

  private stopTimer(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private pump(): void {
    const track = this.track;
    if (!track) return;
    const song = SONGS[track];
    const stepDur = 60 / song.bpm / 4;
    const now = this.synth.now();
    // Tab was throttled in the background: do not play catch-up bursts.
    if (this.nextTime < now - 0.25) this.nextTime = now + 0.05;
    while (this.nextTime < now + 0.3) {
      const bar = Math.floor(this.stepIdx / 16) % song.chords.length;
      const chord = song.chords[bar]!;
      const st = song.step(bar, this.stepIdx % 16, chord);
      const t = this.nextTime;
      if (st.lead !== undefined) this.synth.tone({ type: 'square', f0: midiToFreq(st.lead), t, dur: stepDur * 1.7, vol: 0.12, bus: 'music', attack: 0.006 });
      if (st.bass !== undefined) this.synth.tone({ type: 'triangle', f0: midiToFreq(st.bass), t, dur: stepDur * 1.8, vol: 0.3, bus: 'music', attack: 0.006 });
      if (st.drum === 'k') this.synth.tone({ type: 'sine', f0: 140, f1: 45, t, dur: 0.12, vol: 0.4, bus: 'music' });
      else if (st.drum === 's') this.synth.noise({ filter: 'highpass', f0: 1500, t, dur: 0.09, vol: 0.18, bus: 'music' });
      else if (st.drum === 'h') this.synth.noise({ filter: 'highpass', f0: 6000, t, dur: 0.03, vol: 0.07, bus: 'music' });
      this.nextTime += stepDur;
      this.stepIdx++;
    }
  }
}
