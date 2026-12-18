import Phaser from 'phaser';
import type { GameNet } from '../net';

/** Minimal HUD (FPS, ping). Runs in parallel with GameScene with its own fixed camera. */
export class HudScene extends Phaser.Scene {
  private text!: Phaser.GameObjects.Text;
  private net!: GameNet;

  constructor() {
    super('Hud');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    this.text = this.add
      .text(8, 8, '', { fontFamily: 'monospace', fontSize: '14px', color: '#e5e7eb', stroke: '#000000', strokeThickness: 3 })
      .setScrollFactor(0);
  }

  override update(): void {
    const fps = Math.round(this.game.loop.actualFps);
    this.text.setText(`FPS ${fps}  Ping ${Math.round(this.net.pingMs)} ms`);
  }
}
