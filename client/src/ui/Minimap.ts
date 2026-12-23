import Phaser from 'phaser';
import { uiPoint } from '../render/display';
import type { MapDef, Team } from '@rift/shared';
import type { Snapshot } from '../net';
import { TILE_COLORS, TEAM_COLOR } from '../render/colors';
import { uiState } from '../input/castSettings';
import { HUD_EVENTS } from '../input/HotKeys';
import { ITEM_BAR_HEIGHT, itemBarRight } from './ItemBar';
import { miniSize, miniToWorld, worldToMini, type MiniGeom } from './minimapLogic';

const WIDTH = 210;
const MARGIN = 10;
const PING_MS = 1400;

/**
 * Bottom-right minimap: baked terrain + towers, visible heroes / minions / monsters, the camera frame.
 * Click = ping on the minimap; when the camera is NOT locked to the hero (Space) it also centers the camera there
 * (GameScene handles `minimap-goto`). With the camera locked the click only pings, so the view never fights the lock.
 */
export class Minimap {
  private readonly geom: MiniGeom;
  private readonly img: Phaser.GameObjects.Image;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly pings: { x: number; y: number; born: number }[] = [];
  private ox = 0;
  private oy = 0;

  constructor(private readonly scene: Phaser.Scene, private readonly map: MapDef, private readonly gameScene: Phaser.Scene) {
    const worldW = map.cols * map.tileSize;
    const worldH = map.rows * map.tileSize;
    const { w, h } = miniSize(worldW, worldH, WIDTH);
    this.geom = { w, h, worldW, worldH };

    const key = `minimap-${map.id}`;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const tex = scene.textures.createCanvas(key, map.cols, map.rows);
    if (tex) {
      const ctx = tex.getContext();
      for (let r = 0; r < map.rows; r++) {
        for (let c = 0; c < map.cols; c++) {
          const ch = map.tiles[r]?.[c] ?? '#';
          ctx.fillStyle = (TILE_COLORS[ch] ?? TILE_COLORS['#']!)[0];
          ctx.fillRect(c, r, 1, 1);
        }
      }
      tex.refresh();
    }
    this.img = scene.add.image(0, 0, key).setOrigin(0, 0).setDisplaySize(w, h).setDepth(5);
    this.g = scene.add.graphics().setDepth(6);
    this.zone = scene.add.zone(0, 0, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    this.zone.on('pointerover', () => { uiState.overUi = true; });
    this.zone.on('pointerout', () => { uiState.overUi = false; });
    this.zone.on('pointerdown', (p: Phaser.Input.Pointer) => this.click(p, true));
    scene.input.on('pointermove', this.onMove);
  }

  private readonly onMove = (p: Phaser.Input.Pointer): void => {
    const u = uiPoint(p);
    if (p.isDown && p.leftButtonDown() && this.inside(u.x, u.y)) this.click(p, false);
  };

  private inside(px: number, py: number): boolean {
    return px >= this.ox && py >= this.oy && px <= this.ox + this.geom.w && py <= this.oy + this.geom.h;
  }

  private click(p: Phaser.Input.Pointer, ping: boolean): void {
    const wp = miniToWorld(this.geom, uiPoint(p).x - this.ox, uiPoint(p).y - this.oy);
    if (ping) this.pings.push({ x: wp.x, y: wp.y, born: this.scene.time.now });
    this.scene.game.events.emit(HUD_EVENTS.minimapGoto, wp.x, wp.y);
  }

  destroy(): void {
    this.scene.input.off('pointermove', this.onMove);
    this.img.destroy();
    this.g.destroy();
    this.zone.destroy();
    uiState.overUi = false;
  }

  get size(): { w: number; h: number } {
    return { w: this.geom.w, h: this.geom.h };
  }

  update(snap: Snapshot | null, screenW: number, screenH: number): void {
    this.ox = screenW - this.geom.w - MARGIN;
    // Narrow screens: the item bar would run under the minimap, so lift the minimap above it.
    const lift = this.ox < itemBarRight(screenW) + MARGIN ? ITEM_BAR_HEIGHT : 0;
    this.oy = screenH - this.geom.h - MARGIN - lift;
    this.img.setPosition(this.ox, this.oy);
    this.zone.setPosition(this.ox, this.oy);
    const g = this.g;
    g.clear();
    const { ox, oy } = this;
    const P = (x: number, y: number): { x: number; y: number } => {
      const m = worldToMini(this.geom, x, y);
      return { x: Math.round(ox + m.x), y: Math.round(oy + m.y) };
    };
    g.fillStyle(0x000000, 0.25).fillRect(ox, oy, this.geom.w, this.geom.h);
    if (snap) {
      for (const u of snap.units) {
        if (u.dead && u.kind !== 'tower' && u.kind !== 'nexus') continue;
        const p = P(u.x, u.y);
        const col = u.team === 'neutral' ? 0xfacc15 : TEAM_COLOR[u.team as Team];
        switch (u.kind) {
          case 'nexus':
          case 'tower': {
            const s = u.kind === 'nexus' ? 9 : 6;
            if (u.dead) g.lineStyle(1, 0x6b7280, 1).strokeRect(p.x - s / 2, p.y - s / 2, s, s);
            else g.fillStyle(col, 1).fillRect(p.x - s / 2, p.y - s / 2, s, s).lineStyle(1, 0x000000, 1).strokeRect(p.x - s / 2, p.y - s / 2, s, s);
            break;
          }
          case 'minion':
          case 'summon':
            g.fillStyle(col, 1).fillRect(p.x - 1, p.y - 1, 2, 2);
            break;
          case 'herald':
            g.fillStyle(col, 1).fillCircle(p.x, p.y, 4).lineStyle(1, 0xfde047, 1).strokeCircle(p.x, p.y, 4);
            break;
          case 'boss':
            g.fillStyle(0xc084fc, 1).fillCircle(p.x, p.y, 4);
            break;
          case 'monster':
            g.fillStyle(0xfacc15, 1).fillRect(p.x - 1, p.y - 1, 3, 3);
            break;
          default:
            break;
        }
      }
      for (const h of snap.heroes) {
        if (h.dead) continue;
        const p = P(h.x, h.y);
        g.fillStyle(TEAM_COLOR[h.team as Team], 1).fillCircle(p.x, p.y, h.isLocal ? 5 : 4);
        g.lineStyle(h.isLocal ? 2 : 1, h.isLocal ? 0xffffff : 0x000000, 1).strokeCircle(p.x, p.y, h.isLocal ? 5 : 4);
      }
    }
    // Camera frame.
    const view = this.gameScene.cameras.main.worldView;
    const a = P(Math.max(0, view.x), Math.max(0, view.y));
    const b = P(Math.min(this.geom.worldW, view.right), Math.min(this.geom.worldH, view.bottom));
    g.lineStyle(1, 0xffffff, 0.9).strokeRect(a.x, a.y, Math.max(2, b.x - a.x), Math.max(2, b.y - a.y));
    // Pings.
    const now = this.scene.time.now;
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const pg = this.pings[i]!;
      const k = (now - pg.born) / PING_MS;
      if (k >= 1) {
        this.pings.splice(i, 1);
        continue;
      }
      const p = P(pg.x, pg.y);
      g.lineStyle(2, 0xfde047, 1 - k).strokeCircle(p.x, p.y, 3 + 14 * k);
      g.fillStyle(0xfde047, 1 - k).fillCircle(p.x, p.y, 2);
    }
    g.lineStyle(2, 0x3a4766, 1).strokeRect(ox, oy, this.geom.w, this.geom.h);
  }
}
