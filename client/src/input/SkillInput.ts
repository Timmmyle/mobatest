import Phaser from 'phaser';
import type { SkillSlot } from '@rift/shared';
import type { GameNet } from '../net';
import { devOf, frame } from '../render/frameState';
import { defOf, skillOf } from '../render/heroInfo';
import { testHookEnabled } from '../dev/testHook';
import { castSettings } from './castSettings';
import type { InputController } from './InputController';

/** Skill key bindings (event.code); change here to rebind. */
export const SKILL_KEYS: Readonly<Record<string, SkillSlot>> = {
  Digit1: 1, Digit2: 2, Digit3: 3,
  Numpad1: 1, Numpad2: 2, Numpad3: 3,
};
/** Fallback by produced character (keyboard layouts / IMEs that report an odd `code`). */
const CAST_CHARS: Readonly<Record<string, SkillSlot>> = { '1': 1, '2': 2, '3': 3 };
/** Shift+1/2/3 produce !/@/# on US layouts: treat those characters as level-up 1/2/3. */
const LEVEL_CHARS: Readonly<Record<string, SkillSlot>> = { '!': 1, '@': 2, '#': 3 };

/** Resolves a key event to a skill action, or null when it is not a skill key. */
export function skillKeyAction(ev: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'shiftKey' | 'altKey'>):
  { slot: SkillSlot; level: boolean } | null {
  const byChar = LEVEL_CHARS[ev.key];
  if (byChar) return { slot: byChar, level: true };
  const slot = SKILL_KEYS[ev.code] ?? CAST_CHARS[ev.key];
  if (!slot) return null;
  return { slot, level: ev.ctrlKey || ev.shiftKey || ev.altKey };
}

export const SKILL_BINDINGS = {
  toggleMode: 'F1',
  devResetCooldowns: 'F2',
  devLevel10: 'F3',
  devTeleport: 'F4',
  cancelAim: 'Escape',
} as const;

/**
 * 1/2/3 cast, Ctrl+1/2/3 level up (Shift+1/2/3 also works because browsers reserve Ctrl+digit for tab switching),
 * quick cast vs hold-to-aim, and the dev keys. The client only sends intent; the server decides.
 */
export class SkillInput {
  /** Slot currently being aimed (hold-to-aim mode), or null. */
  aiming: SkillSlot | null = null;

  constructor(
    scene: Phaser.Scene,
    private readonly net: GameNet,
    private readonly input: InputController,
    private readonly canAct: () => boolean,
  ) {
    // Listen on window (capture) instead of the Phaser keyboard plugin: Phaser drops events whose
    // default was already prevented (some browsers/hosts do that for Shift/Ctrl+digit), which
    // silently broke Shift+1/2/3 level-up.
    const dev = testHookEnabled();
    const onDown = (ev: KeyboardEvent): void => {
      if (ev.repeat) return;
      const action = skillKeyAction(ev);
      if (action) {
        const { slot } = action;
        if (action.level) {
          this.net.levelSkill(slot);
          ev.preventDefault();
          return;
        }
        if (!this.canAct()) return;
        if (castSettings.mode === 'quick') this.cast(slot);
        else this.aiming = slot;
        return;
      }
      switch (ev.code) {
        case SKILL_BINDINGS.toggleMode:
          castSettings.toggle();
          this.aiming = null;
          ev.preventDefault();
          break;
        case SKILL_BINDINGS.cancelAim:
          this.aiming = null;
          break;
        case SKILL_BINDINGS.devResetCooldowns:
          if (dev) devOf(this.net)?.resetCooldowns();
          ev.preventDefault();
          break;
        case SKILL_BINDINGS.devLevel10:
          if (dev) devOf(this.net)?.setLevel(10);
          ev.preventDefault();
          break;
        case SKILL_BINDINGS.devTeleport:
          if (dev) devOf(this.net)?.teleport(this.input.aim.x, this.input.aim.y);
          ev.preventDefault();
          break;
      }
    };
    const onUp = (ev: KeyboardEvent): void => {
      const slot = skillKeyAction(ev)?.slot;
      if (slot && this.aiming === slot) {
        this.aiming = null;
        if (this.canAct()) this.cast(slot);
      }
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    const onPointer = (p: Phaser.Input.Pointer): void => {
      if (p.rightButtonDown()) this.aiming = null;
    };
    scene.input.on('pointerdown', onPointer);
    // Losing focus while holding a key would never deliver keyup.
    const onBlur = (): void => { this.aiming = null; };
    window.addEventListener('blur', onBlur);
    scene.events.once('shutdown', () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      scene.input.off('pointerdown', onPointer);
      window.removeEventListener('blur', onBlur);
    });
  }

  private cast(slot: SkillSlot): void {
    const local = frame.snap?.local;
    const def = local ? skillOf(defOf(local), slot) : undefined;
    const msg: Parameters<GameNet['cast']>[0] = { slot, point: { x: this.input.aim.x, y: this.input.aim.y } };
    // Only unit-targeted skills use the hovered enemy; the server falls back to nearest-to-cursor otherwise.
    if (this.input.hoverId && (!def || def.targeting === 'unit')) msg.targetId = this.input.hoverId;
    this.net.cast(msg);
  }
}
