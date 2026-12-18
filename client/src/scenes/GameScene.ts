import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import type { EntityView, GameNet } from '../net';
import { drawMap, type MapView } from '../render/mapRenderer';
import { drawStructures } from '../render/structures';
import { EntityLayer, bodyBox, isStatic } from '../render/entityRenderer';
import { ProjectileLayer } from '../render/projectileRenderer';
import { DamageNumbers } from '../render/floatText';
import { attackTargetOf, frame } from '../render/frameState';
import { InputController } from '../input/InputController';
import { installTestHook } from '../dev/testHook';

const EDGE_PX = 24;
const EDGE_SPEED = 900; // px/s
const FOLLOW_LERP = 0.15;
/** Camera jumps instead of gliding when the hero is this far from center (spawn, respawn, blink). */
const SNAP_DISTANCE = 600;
/** Camera looks slightly above the feet so the standing body is centered. */
const CAM_Y_OFFSET = -16;

export class GameScene extends Phaser.Scene {
  private net!: GameNet;
  private map!: MapDef;
  private view!: MapView;
  private layer!: EntityLayer;
  private projectiles!: ProjectileLayer;
  private numbers!: DamageNumbers;
  private input2!: InputController;
  /** False until the camera has snapped onto the local hero (first frame, re-lock). */
  private wasLocked = false;
  private latestEnemies: EntityView[] = [];

  constructor() {
    super('Game');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    this.map = this.registry.get('map') as MapDef;
    const worldW = this.map.cols * this.map.tileSize;
    const worldH = this.map.rows * this.map.tileSize;
    this.view = drawMap(this, this.map);
    drawStructures(this, this.map, this.view);
    this.layer = new EntityLayer(this, this.view);
    this.projectiles = new ProjectileLayer(this);
    this.numbers = new DamageNumbers(this);
    // Pad the camera bounds by half a viewport on every side so the locked camera can
    // keep the hero centered even at the map edges (area outside the map shows background).
    const fitBounds = (): void => {
      const cam = this.cameras.main;
      const halfW = cam.width / cam.zoom / 2;
      const halfH = cam.height / cam.zoom / 2;
      cam.setBounds(-halfW, -halfH, worldW + halfW * 2, worldH + halfH * 2);
    };
    fitBounds();
    this.scale.on('resize', fitBounds);
    this.events.once('shutdown', () => this.scale.off('resize', fitBounds));
    this.cameras.main.setBackgroundColor('#111111');
    this.input2 = new InputController(
      this,
      this.net,
      (x, y) => this.pickEnemy(x, y),
      () => !(frame.snap?.local?.dead ?? false),
    );
    installTestHook(this.net);

    const offs = [
      this.net.on('damage', (ev) => {
        this.numbers.spawn(ev);
        this.layer.flash(ev.targetId);
      }),
    ];
    this.scene.launch('Hud');
    this.events.once('shutdown', () => {
      for (const off of offs) off();
      this.scene.stop('Hud');
    });
  }

  /** Enemy whose standing body (not just the feet ring) contains the world point; front-most wins. */
  private pickEnemy(wx: number, wy: number): EntityView | null {
    let best: EntityView | null = null;
    for (const e of this.latestEnemies) {
      const b = bodyBox(e);
      if (wx < b.x0 || wx > b.x1 || wy < b.y0 || wy > b.y1) continue;
      if (!best || e.y > best.y) best = e;
    }
    return best;
  }

  override update(_t: number, dtMs: number): void {
    const snap = this.net.snapshot();
    frame.snap = snap;
    const all: EntityView[] = [...snap.heroes, ...snap.units];
    const myTeam = snap.local?.team ?? this.net.team;
    this.latestEnemies = all.filter((e) => !e.dead && !isStatic(e) && e.team !== myTeam && e.id !== snap.local?.id);
    this.layer.sync(all, snap.timeMs, attackTargetOf(snap.local));
    this.projectiles.sync(snap);
    this.numbers.update();

    const cam = this.cameras.main;
    if (this.input2.cameraLocked) {
      const me = snap.local;
      if (me) {
        const cx = cam.scrollX + cam.width / 2;
        const cy = cam.scrollY + cam.height / 2;
        const ty = me.y + CAM_Y_OFFSET;
        const far = Math.hypot(me.x - cx, ty - cy) > SNAP_DISTANCE;
        if (!this.wasLocked || far) {
          cam.centerOn(me.x, ty);
        } else {
          // Frame-rate independent smoothing: same feel at 30 or 144 FPS.
          const k = 1 - Math.pow(1 - FOLLOW_LERP, dtMs / (1000 / 60));
          cam.centerOn(cx + (me.x - cx) * k, cy + (ty - cy) * k);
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
    this.wasLocked = this.input2.cameraLocked && !!snap.local;
    cam.scrollX = Math.round(cam.scrollX);
    cam.scrollY = Math.round(cam.scrollY);
    this.input2.update();
  }
}
