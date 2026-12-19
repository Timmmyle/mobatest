import Phaser from 'phaser';
import type { Vec2 } from '@rift/shared';
import type { EntityView, GameNet } from '../net';

/** Key bindings; change here to rebind. */
export const KEYMAP = {
  up: 'W',
  down: 'S',
  left: 'A',
  right: 'D',
  cameraLock: 'SPACE',
} as const;

/** Mouse bindings. */
export const MOUSE = {
  /** Re-send the attack command while the button is held (ms). */
  holdRepeatMs: 200,
} as const;

const SWORD_CURSOR =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>" +
  "<path d='M4 28 L8 24 L22 10 L26 6 L26 12 L12 26 Z' fill='%23e5e7eb' stroke='%23111' stroke-width='1.5'/>" +
  "<path d='M6 20 L12 26 M3 25 L7 29' stroke='%23b45309' stroke-width='3'/></svg>\") 4 4, crosshair";

/** Finds the enemy whose standing body is under a world point (null if none). */
export type PickEnemy = (wx: number, wy: number) => EntityView | null;

/** Reads WASD + mouse each frame and feeds GameNet. Also owns the camera-lock toggle. */
export class InputController {
  private readonly keys: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private readonly lockKey: Phaser.Input.Keyboard.Key;
  private holding = false;
  private lastAttackAt = -1e9;
  private cursorIsSword = false;
  cameraLocked = true;
  /** Set by the scene: true while aiming a skill or hovering the HUD, so the click is not a basic attack. */
  blockAttack: () => boolean = () => false;
  readonly aim: Vec2 = { x: 0, y: 0 };
  /** Enemy currently under the cursor. */
  hoverId = '';

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly net: GameNet,
    private readonly pick: PickEnemy,
    private readonly canAct: () => boolean,
  ) {
    const kb = scene.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = {
      up: kb.addKey(K[KEYMAP.up]),
      down: kb.addKey(K[KEYMAP.down]),
      left: kb.addKey(K[KEYMAP.left]),
      right: kb.addKey(K[KEYMAP.right]),
    };
    this.lockKey = kb.addKey(K[KEYMAP.cameraLock]);
    this.lockKey.on('down', () => (this.cameraLocked = !this.cameraLocked));
    scene.input.mouse?.disableContextMenu();
    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!p.leftButtonDown() || this.blockAttack()) return;
      this.holding = true;
      this.sendAttack(true);
    });
    scene.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!p.leftButtonDown()) this.holding = false;
    });
    scene.events.once('shutdown', () => scene.input.setDefaultCursor(''));
  }

  private sendAttack(force: boolean): void {
    const now = this.scene.time.now;
    if (!force && now - this.lastAttackAt < MOUSE.holdRepeatMs) return;
    if (!this.canAct() || this.blockAttack()) return;
    this.lastAttackAt = now;
    const target = this.pick(this.aim.x, this.aim.y);
    if (target) this.net.attack({ targetId: target.id });
    else this.net.attack({ point: { x: this.aim.x, y: this.aim.y } });
  }

  /** Call once per frame (after the camera moved so the aim is in current world coordinates). */
  update(): void {
    let x = (this.keys.right.isDown ? 1 : 0) - (this.keys.left.isDown ? 1 : 0);
    let y = (this.keys.down.isDown ? 1 : 0) - (this.keys.up.isDown ? 1 : 0);
    if (x !== 0 && y !== 0) {
      const inv = Math.SQRT1_2;
      x *= inv;
      y *= inv;
    }
    const p = this.scene.input.activePointer;
    const w = this.scene.cameras.main.getWorldPoint(p.x, p.y);
    this.aim.x = w.x;
    this.aim.y = w.y;
    this.net.setInput({ x, y }, this.aim);

    const hover = this.pick(w.x, w.y);
    this.hoverId = hover?.id ?? '';
    const wantSword = hover !== null;
    if (wantSword !== this.cursorIsSword) {
      this.cursorIsSword = wantSword;
      this.scene.input.setDefaultCursor(wantSword ? SWORD_CURSOR : '');
    }

    if (this.holding) {
      if (!p.leftButtonDown()) this.holding = false;
      else this.sendAttack(false);
    }
  }
}
