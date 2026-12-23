import type { Synth } from './synth';

/** One chiptune sound effect: schedules its nodes at time t, returns its length in ms (for voice accounting). */
export type Recipe = (s: Synth, t: number, g: number, p: number) => number;

const arp = (s: Synth, t: number, notes: number[], step: number, type: OscillatorType, vol: number, p: number): void => {
  notes.forEach((f, i) => s.tone({ type, f0: f * p, t: t + i * step, dur: step * 1.6, vol }));
};

export const SFX = {
  uiClick: (s, t, g) => {
    s.tone({ f0: 660, f1: 990, t, dur: 0.06, vol: 0.16 * g });
    return 80;
  },
  uiBack: (s, t, g) => {
    s.tone({ f0: 520, f1: 330, t, dur: 0.07, vol: 0.16 * g });
    return 90;
  },
  uiHover: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 880, t, dur: 0.03, vol: 0.07 * g });
    return 40;
  },
  attackMelee: (s, t, g, p) => {
    s.noise({ filter: 'bandpass', f0: 1800 * p, f1: 600, q: 0.8, t, dur: 0.1, vol: 0.28 * g });
    s.tone({ type: 'sawtooth', f0: 210 * p, f1: 90, t, dur: 0.08, vol: 0.1 * g });
    return 110;
  },
  attackRanged: (s, t, g, p) => {
    s.tone({ f0: 900 * p, f1: 300, t, dur: 0.09, vol: 0.12 * g });
    s.tone({ type: 'triangle', f0: 520 * p, f1: 240, t: t + 0.02, dur: 0.1, vol: 0.14 * g });
    return 130;
  },
  castFire: (s, t, g, p) => {
    s.noise({ filter: 'lowpass', f0: 1400, f1: 260, t, dur: 0.38, vol: 0.3 * g });
    s.tone({ type: 'sawtooth', f0: 160 * p, f1: 520 * p, t, dur: 0.3, vol: 0.1 * g });
    s.tone({ f0: 300 * p, f1: 900 * p, t, dur: 0.12, vol: 0.08 * g });
    return 400;
  },
  castArrow: (s, t, g, p) => {
    s.noise({ filter: 'highpass', f0: 3200, f1: 1000, t, dur: 0.13, vol: 0.2 * g });
    s.tone({ type: 'triangle', f0: 1400 * p, f1: 400, t, dur: 0.16, vol: 0.14 * g });
    return 180;
  },
  castSlash: (s, t, g, p) => {
    s.noise({ filter: 'bandpass', f0: 3500, f1: 700, q: 1.2, t, dur: 0.2, vol: 0.3 * g });
    s.tone({ f0: 440 * p, f1: 200, t, dur: 0.1, vol: 0.1 * g });
    return 220;
  },
  castRock: (s, t, g, p) => {
    s.tone({ type: 'square', f0: 110 * p, f1: 55, t, dur: 0.22, vol: 0.16 * g });
    s.noise({ filter: 'lowpass', f0: 700, f1: 150, t, dur: 0.28, vol: 0.3 * g });
    return 300;
  },
  castQuake: (s, t, g) => {
    s.tone({ type: 'sawtooth', f0: 70, f1: 32, t, dur: 0.7, vol: 0.2 * g });
    s.noise({ filter: 'lowpass', f0: 500, f1: 90, t, dur: 0.8, vol: 0.38 * g });
    s.tone({ type: 'square', f0: 48, f1: 30, t: t + 0.1, dur: 0.5, vol: 0.12 * g });
    return 850;
  },
  castSmoke: (s, t, g) => {
    s.noise({ filter: 'highpass', f0: 2400, f1: 5200, t, dur: 0.4, vol: 0.16 * g });
    s.noise({ filter: 'bandpass', f0: 1200, f1: 500, q: 0.6, t, dur: 0.3, vol: 0.1 * g });
    return 420;
  },
  castDash: (s, t, g) => {
    s.noise({ filter: 'bandpass', f0: 600, f1: 2600, q: 1, t, dur: 0.16, vol: 0.24 * g });
    return 180;
  },
  castGeneric: (s, t, g, p) => {
    s.tone({ f0: 440 * p, f1: 660 * p, t, dur: 0.12, vol: 0.12 * g });
    s.tone({ type: 'triangle', f0: 330 * p, f1: 560 * p, t: t + 0.04, dur: 0.14, vol: 0.14 * g });
    return 200;
  },
  castIce: (s, t, g, p) => {
    arp(s, t, [1320, 1760, 2093], 0.045, 'triangle', 0.1 * g, p);
    s.noise({ filter: 'highpass', f0: 4200, f1: 2200, t, dur: 0.22, vol: 0.12 * g });
    return 260;
  },
  castGun: (s, t, g, p) => {
    s.noise({ filter: 'bandpass', f0: 2200 * p, f1: 900, q: 1, t, dur: 0.05, vol: 0.18 * g });
    s.tone({ type: 'square', f0: 260 * p, f1: 90, t, dur: 0.05, vol: 0.07 * g });
    return 60;
  },
  castBoom: (s, t, g, p) => {
    s.noise({ filter: 'lowpass', f0: 1800, f1: 120, t, dur: 0.4, vol: 0.36 * g });
    s.tone({ type: 'sawtooth', f0: 130 * p, f1: 38, t, dur: 0.35, vol: 0.18 * g });
    return 450;
  },
  castRoar: (s, t, g, p) => {
    s.tone({ type: 'sawtooth', f0: 120 * p, f1: 70, t, dur: 0.6, vol: 0.2 * g });
    s.tone({ type: 'square', f0: 180 * p, f1: 90, t: t + 0.03, dur: 0.5, vol: 0.1 * g });
    s.noise({ filter: 'bandpass', f0: 700, f1: 300, q: 0.7, t, dur: 0.55, vol: 0.22 * g });
    return 650;
  },
  castBell: (s, t, g, p) => {
    s.tone({ type: 'triangle', f0: 880 * p, t, dur: 0.5, vol: 0.14 * g });
    s.tone({ f0: 1320 * p, t, dur: 0.35, vol: 0.07 * g });
    s.tone({ type: 'triangle', f0: 2217 * p, t, dur: 0.2, vol: 0.05 * g });
    return 520;
  },
  castChain: (s, t, g, p) => {
    for (let i = 0; i < 4; i++) s.tone({ type: 'square', f0: (900 + i * 130) * p, f1: 500, t: t + i * 0.03, dur: 0.03, vol: 0.08 * g });
    s.noise({ filter: 'bandpass', f0: 1800, f1: 600, q: 1.2, t, dur: 0.2, vol: 0.2 * g });
    s.tone({ type: 'sawtooth', f0: 180 * p, f1: 360 * p, t: t + 0.08, dur: 0.14, vol: 0.1 * g });
    return 260;
  },
  castShield: (s, t, g, p) => {
    s.tone({ type: 'sine', f0: 300 * p, f1: 900 * p, t, dur: 0.25, vol: 0.14 * g });
    s.tone({ type: 'square', f0: 120 * p, t, dur: 0.3, vol: 0.05 * g });
    s.noise({ filter: 'highpass', f0: 3000, f1: 6000, t, dur: 0.15, vol: 0.1 * g });
    return 320;
  },
  castLaser: (s, t, g, p) => {
    s.tone({ type: 'sawtooth', f0: 2400 * p, f1: 300, t, dur: 0.16, vol: 0.12 * g });
    s.tone({ type: 'square', f0: 1200 * p, f1: 150, t, dur: 0.12, vol: 0.06 * g });
    s.noise({ filter: 'highpass', f0: 4000, f1: 1500, t, dur: 0.1, vol: 0.12 * g });
    return 190;
  },
  castZap: (s, t, g, p) => {
    for (let i = 0; i < 5; i++) s.tone({ type: 'sawtooth', f0: (500 + ((i * 337) % 700)) * p, f1: 200, t: t + i * 0.035, dur: 0.04, vol: 0.09 * g });
    s.noise({ filter: 'bandpass', f0: 2600, f1: 900, q: 0.8, t, dur: 0.22, vol: 0.18 * g });
    return 260;
  },
  castDrain: (s, t, g, p) => {
    s.tone({ type: 'sine', f0: 700 * p, f1: 180 * p, t, dur: 0.4, vol: 0.14 * g });
    s.tone({ type: 'triangle', f0: 350 * p, f1: 560 * p, t: t + 0.15, dur: 0.25, vol: 0.12 * g });
    s.noise({ filter: 'lowpass', f0: 900, f1: 200, t, dur: 0.35, vol: 0.12 * g });
    return 420;
  },
  castBone: (s, t, g, p) => {
    for (let i = 0; i < 6; i++) s.noise({ filter: 'bandpass', f0: (1800 + i * 300) * p, f1: 700, q: 2, t: t + i * 0.04, dur: 0.04, vol: 0.2 * g });
    s.tone({ type: 'square', f0: 95 * p, f1: 50, t, dur: 0.25, vol: 0.14 * g });
    return 320;
  },
  castCurse: (s, t, g, p) => {
    s.tone({ type: 'sawtooth', f0: 110 * p, f1: 82 * p, t, dur: 0.7, vol: 0.14 * g });
    s.tone({ type: 'sawtooth', f0: 116 * p, f1: 87 * p, t, dur: 0.7, vol: 0.12 * g });
    s.noise({ filter: 'bandpass', f0: 500, f1: 250, q: 0.7, t, dur: 0.6, vol: 0.14 * g });
    return 720;
  },
  castHoly: (s, t, g, p) => {
    arp(s, t, [784, 988, 1175, 1568], 0.06, 'triangle', 0.12 * g, p);
    s.tone({ type: 'sine', f0: 392 * p, t, dur: 0.5, vol: 0.1 * g });
    return 450;
  },
  castCharge: (s, t, g, p) => {
    s.tone({ type: 'sawtooth', f0: 110 * p, f1: 880 * p, t, dur: 1.45, vol: 0.1 * g });
    s.tone({ type: 'sine', f0: 220 * p, f1: 1760 * p, t, dur: 1.45, vol: 0.08 * g });
    s.noise({ filter: 'highpass', f0: 1000, f1: 7000, t, dur: 1.4, vol: 0.07 * g });
    return 1500;
  },
  castJudgment: (s, t, g, p) => {
    s.noise({ filter: 'lowpass', f0: 4000, f1: 200, t, dur: 0.8, vol: 0.4 * g });
    s.tone({ type: 'sawtooth', f0: 1800 * p, f1: 120, t, dur: 0.7, vol: 0.2 * g });
    arp(s, t, [1047, 1319, 1568, 2093], 0.05, 'square', 0.08 * g, p);
    return 900;
  },
  castUndying: (s, t, g, p) => {
    s.tone({ type: 'sine', f0: 70 * p, f1: 55, t, dur: 0.18, vol: 0.28 * g });
    s.tone({ type: 'sine', f0: 70 * p, f1: 55, t: t + 0.25, dur: 0.18, vol: 0.28 * g });
    s.tone({ type: 'sawtooth', f0: 90 * p, f1: 220 * p, t: t + 0.35, dur: 0.5, vol: 0.14 * g });
    s.noise({ filter: 'lowpass', f0: 700, f1: 200, t: t + 0.3, dur: 0.5, vol: 0.18 * g });
    return 900;
  },
  castSnap: (s, t, g, p) => {
    s.tone({ type: 'square', f0: 1500 * p, f1: 300, t, dur: 0.05, vol: 0.14 * g });
    s.noise({ filter: 'bandpass', f0: 2500, f1: 900, q: 1, t, dur: 0.18, vol: 0.2 * g });
    s.tone({ type: 'sawtooth', f0: 400 * p, f1: 120, t: t + 0.04, dur: 0.12, vol: 0.1 * g });
    return 220;
  },
  castTrap: (s, t, g, p) => {
    s.tone({ type: 'square', f0: 1100 * p, t, dur: 0.03, vol: 0.09 * g });
    s.tone({ type: 'square', f0: 1500 * p, t: t + 0.07, dur: 0.03, vol: 0.09 * g });
    s.tone({ type: 'triangle', f0: 600 * p, f1: 300, t: t + 0.12, dur: 0.1, vol: 0.08 * g });
    return 240;
  },
  castMech: (s, t, g, p) => {
    s.tone({ type: 'sawtooth', f0: 80 * p, f1: 420 * p, t, dur: 0.3, vol: 0.16 * g });
    s.noise({ filter: 'bandpass', f0: 800, f1: 3000, q: 0.8, t, dur: 0.3, vol: 0.22 * g });
    s.tone({ type: 'square', f0: 60 * p, f1: 40, t: t + 0.25, dur: 0.2, vol: 0.14 * g });
    return 480;
  },
  castFail: (s, t, g) => {
    s.tone({ f0: 160, f1: 110, t, dur: 0.1, vol: 0.12 * g });
    return 120;
  },
  hit: (s, t, g, p) => {
    s.noise({ filter: 'lowpass', f0: 2600, f1: 400, t, dur: 0.07, vol: 0.3 * g });
    s.tone({ f0: 190 * p, f1: 80, t, dur: 0.07, vol: 0.14 * g });
    return 90;
  },
  hurt: (s, t, g) => {
    s.tone({ f0: 240, f1: 90, t, dur: 0.16, vol: 0.2 * g });
    s.noise({ filter: 'lowpass', f0: 1800, f1: 300, t, dur: 0.12, vol: 0.28 * g });
    return 180;
  },
  towerShot: (s, t, g) => {
    s.tone({ type: 'sawtooth', f0: 720, f1: 120, t, dur: 0.2, vol: 0.14 * g });
    s.noise({ filter: 'bandpass', f0: 2000, f1: 500, t, dur: 0.12, vol: 0.2 * g });
    return 220;
  },
  towerDie: (s, t, g) => {
    s.noise({ filter: 'lowpass', f0: 900, f1: 60, t, dur: 0.9, vol: 0.5 * g });
    s.tone({ type: 'sawtooth', f0: 130, f1: 35, t, dur: 0.9, vol: 0.2 * g });
    return 900;
  },
  monsterDie: (s, t, g) => {
    s.tone({ f0: 320, f1: 60, t, dur: 0.3, vol: 0.16 * g });
    s.noise({ filter: 'lowpass', f0: 1200, f1: 150, t, dur: 0.3, vol: 0.3 * g });
    return 320;
  },
  minionDie: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 420, f1: 140, t, dur: 0.1, vol: 0.14 * g });
    return 110;
  },
  kill: (s, t, g) => {
    arp(s, t, [523, 659, 784, 1047], 0.06, 'square', 0.11 * g, 1);
    return 400;
  },
  death: (s, t, g) => {
    s.tone({ f0: 392, f1: 98, t, dur: 0.5, vol: 0.16 * g });
    s.tone({ type: 'triangle', f0: 196, f1: 49, t, dur: 0.5, vol: 0.2 * g });
    return 520;
  },
  heroDown: (s, t, g) => {
    s.tone({ f0: 330, f1: 120, t, dur: 0.3, vol: 0.12 * g });
    return 320;
  },
  levelUp: (s, t, g) => {
    arp(s, t, [523, 659, 784, 1047, 1319], 0.07, 'triangle', 0.22 * g, 1);
    arp(s, t, [1047, 1319], 0.14, 'square', 0.05 * g, 1);
    return 600;
  },
  skillLearn: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 700, f1: 1400, t, dur: 0.1, vol: 0.2 * g });
    s.tone({ f0: 1400, t: t + 0.09, dur: 0.08, vol: 0.08 * g });
    return 200;
  },
  gold: (s, t, g) => {
    s.tone({ f0: 1319, t, dur: 0.05, vol: 0.09 * g });
    s.tone({ f0: 1760, t: t + 0.05, dur: 0.09, vol: 0.09 * g });
    return 150;
  },
  buy: (s, t, g) => {
    s.tone({ type: 'square', f0: 988, t, dur: 0.05, vol: 0.1 * g });
    s.tone({ type: 'square', f0: 1319, t: t + 0.05, dur: 0.05, vol: 0.1 * g });
    s.tone({ type: 'triangle', f0: 1760, t: t + 0.1, dur: 0.12, vol: 0.14 * g });
    return 260;
  },
  sell: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 1568, t, dur: 0.06, vol: 0.12 * g });
    s.tone({ type: 'square', f0: 1047, t: t + 0.06, dur: 0.06, vol: 0.08 * g });
    s.tone({ type: 'triangle', f0: 698, t: t + 0.12, dur: 0.1, vol: 0.1 * g });
    return 240;
  },
  recallStart: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 330, f1: 660, t, dur: 0.5, vol: 0.14 * g });
    s.tone({ type: 'sine', f0: 495, f1: 990, t: t + 0.05, dur: 0.5, vol: 0.08 * g });
    return 560;
  },
  recallDone: (s, t, g) => {
    s.noise({ filter: 'highpass', f0: 2500, f1: 6000, t, dur: 0.25, vol: 0.12 * g });
    s.tone({ type: 'triangle', f0: 660, f1: 1760, t, dur: 0.3, vol: 0.18 * g });
    s.tone({ type: 'sine', f0: 1320, f1: 2640, t: t + 0.1, dur: 0.25, vol: 0.08 * g });
    return 400;
  },
  respawn: (s, t, g) => {
    s.tone({ type: 'triangle', f0: 300, f1: 900, t, dur: 0.22, vol: 0.2 * g });
    return 240;
  },
  alert: (s, t, g) => {
    s.tone({ type: 'sawtooth', f0: 220, f1: 330, t, dur: 0.35, vol: 0.12 * g });
    s.tone({ type: 'sawtooth', f0: 165, f1: 247, t: t + 0.3, dur: 0.4, vol: 0.12 * g });
    return 750;
  },
  multiKill: (s, t, g) => {
    arp(s, t, [659, 880, 1175, 1568], 0.07, 'square', 0.13 * g, 1);
    arp(s, t, [330, 440, 587, 784], 0.07, 'triangle', 0.2 * g, 1);
    return 500;
  },
  victory: (s, t, g) => {
    arp(s, t, [523, 659, 784, 1047, 784, 1047, 1319], 0.12, 'square', 0.12 * g, 1);
    arp(s, t, [262, 330, 392, 523], 0.21, 'triangle', 0.18 * g, 1);
    return 1100;
  },
  defeat: (s, t, g) => {
    arp(s, t, [392, 349, 311, 262], 0.2, 'triangle', 0.22 * g, 1);
    s.tone({ type: 'sawtooth', f0: 98, f1: 65, t: t + 0.4, dur: 0.6, vol: 0.1 * g });
    return 1100;
  },
} satisfies Record<string, Recipe>;

export type SfxName = keyof typeof SFX;

/** Limiter priority: key moments may exceed the voice cap (2), frequent noises are droppable (0). */
export const SFX_PRIORITY: Partial<Record<SfxName, number>> = {
  kill: 2, multiKill: 2, death: 2, levelUp: 2, victory: 2, defeat: 2, towerDie: 2, alert: 2, uiClick: 2, uiBack: 2, buy: 2, sell: 2, recallDone: 1, hurt: 1, skillLearn: 1, castJudgment: 1, castUndying: 1,
};
