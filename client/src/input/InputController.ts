import Phaser from 'phaser';
import type { Vec2 } from '@rift/shared';
import type { GameNet } from '../net';

/** Key bindings; change here to rebind. */
export const KEYMAP = {
  up: 'W',
  down: 'S',
  left: 'A',
  right: 'D',
  cameraLock: 'SPACE',
} as const;

/** Reads WASD + cursor (world px) each frame and feeds GameNet. Also owns the camera-lock toggle. */
export class InputController {
  private readonly keys: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private readonly lockKey: Phaser.Input.Keyboard.Key;
  cameraLocked = true;
  readonly aim: Vec2 = { x: 0, y: 0 };

  constructor(private readonly scene: Phaser.Scene, private readonly net: GameNet) {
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
  }
}
