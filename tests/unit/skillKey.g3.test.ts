// G3 – skill key resolution (GD §3): 1/2/3 cast; Shift/Ctrl/Alt + 1/2/3 level up; Shift+digit may arrive as ! @ #.
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
// Non-literal specifier: the root tsconfig (no DOM lib) must not typecheck client code through tests/.
const SKILL_INPUT = new URL('../../client/src/input/SkillInput.ts', import.meta.url).href;
type Ev = { code: string; key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
const { skillKeyAction } = (await import(/* @vite-ignore */ SKILL_INPUT)) as {
  skillKeyAction(e: Ev): { slot: number; level: boolean } | null;
};
const ev = (o: Partial<Ev>): Ev => ({ code: '', key: '', ctrlKey: false, shiftKey: false, altKey: false, ...o });

describe('skillKeyAction', () => {
  it('plain digits cast', () => {
    for (const n of [1, 2, 3]) expect(skillKeyAction(ev({ code: `Digit${n}`, key: `${n}` }))).toEqual({ slot: n, level: false });
    expect(skillKeyAction(ev({ code: 'Numpad2', key: '2' }))).toEqual({ slot: 2, level: false });
  });
  it('Shift / Ctrl / Alt + digit level up (by code)', () => {
    expect(skillKeyAction(ev({ code: 'Digit1', key: '!', shiftKey: true }))).toEqual({ slot: 1, level: true });
    expect(skillKeyAction(ev({ code: 'Digit3', key: '3', ctrlKey: true }))).toEqual({ slot: 3, level: true });
    expect(skillKeyAction(ev({ code: 'Digit2', key: '2', altKey: true }))).toEqual({ slot: 2, level: true });
  });
  it('!, @, # characters level up even with an odd/empty code', () => {
    expect(skillKeyAction(ev({ key: '!', shiftKey: true }))).toEqual({ slot: 1, level: true });
    expect(skillKeyAction(ev({ key: '@', shiftKey: true }))).toEqual({ slot: 2, level: true });
    expect(skillKeyAction(ev({ key: '#', code: 'Digit3', shiftKey: true }))).toEqual({ slot: 3, level: true });
  });
  it('unrelated keys are ignored', () => {
    for (const [code, key] of [['KeyW', 'w'], ['Digit4', '4'], ['F1', 'F1'], ['Space', ' ']]) expect(skillKeyAction(ev({ code, key }))).toBeNull();
  });
});
