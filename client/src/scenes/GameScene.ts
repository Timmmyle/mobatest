import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import type { EntityView, GameNet } from '../net';
import { drawMap } from '../render/mapRenderer';
import { EntityLayer } from '../render/entityRenderer';
import { InputController } from '../input/InputController';

const EDGE_PX = 24;
const EDGE_SPEED = 900; // px/s
const FOLLOW_LERP = 0.15;

export class GameScene extends Phaser.Scene {
  private net!: GameNet;
  private map!: MapDef;
  private layer!: EntityLayer;
  private input2!: InputController;
  private wasLocked = true;

  constructor() {
    super('Game');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    this.map = this.registry.get('map') as MapDef;
    const worldW = this.map.cols * this.map.tileSize;
    const worldH = this.map.rows * this.map.tileSize;
    drawMap(this, this.map);
    this.layer = new EntityLayer(this);
    this.cameras.main.setBounds(0, 0, worldW, worldH);
    this.cameras.main.setBackgroundColor('#111111');
    this.input2 = new InputController(this, this.net);
    this.scene.launch('Hud');
    this.events.once('shutdown', () => this.scene.stop('Hud'));
  }

  override update(_t: number, dtMs: number): void {
    const snap = this.net.snapshot();
    const all: EntityView[] = [...snap.heroes, ...snap.units];
    this.layer.sync(all);

    const cam = this.cameras.main;
    if (this.input2.cameraLocked) {
      const me = snap.local;
      if (me) {
        const cx = cam.scrollX + cam.width / 2;
        const cy = cam.scrollY + cam.height / 2;
        if (!this.wasLocked) {
          cam.centerOn(me.x, me.y);
        } else {
          cam.centerOn(cx + (me.x - cx) * FOLLOW_LERP, cy + (me.y - cy) * FOLLOW_LERP);
        }
      }
    } else {
      const p = this.input.activePointer;
      const inWindow = p.x >= 0 && p.y >= 0 && p.x <= cam.width && p.y <= cam.height;
      if (inWindow) {
        const step = (EDGE_SPEED * dtMs) / 1000;
        if (p.x < EDGE_PX) cam.scrollX -= step;
        else if (p.x > cam.width - EDGE_PX) cam.scrollX += step;
        if (p.y < EDGE_PX) cam.scrollY -= step;
        else if (p.y > cam.height - EDGE_PX) cam.scrollY += step;
      }
    }
    this.wasLocked = this.input2.cameraLocked;
    cam.scrollX = Math.round(cam.scrollX);
    cam.scrollY = Math.round(cam.scrollY);
    this.input2.update();
  }
}
