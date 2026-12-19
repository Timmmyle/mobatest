import Phaser from 'phaser';
import { getItem, type DeathEvent, type MapDef, type ShopEvent, type Team } from '@rift/shared';
import type { ConnState, GameNet, Snapshot } from '../net';
import { frame } from '../render/frameState';
import { css, TEAM_COLOR } from '../render/colors';
import { SkillBar } from './SkillBar';
import { bannerFor } from './announce';
import { PauseMenu } from './PauseMenu';
import { makeButton, type ButtonHandle } from './widgets';
import { leaveToMenu } from '../scenes/flow';
import { audioSettings } from '../audio';
import { HUD_EVENTS } from '../input/HotKeys';
import { uiState } from '../input/castSettings';
import { recallProgress } from '../render/recallLogic';
import { ItemBar } from './ItemBar';
import { ShopPanel } from './ShopPanel';
import { Scoreboard } from './Scoreboard';
import { Minimap } from './Minimap';
import { nameIndex } from './scoreboardLogic';
import { shopFailText, sellValue } from './shopLogic';

const FEED_MAX = 5;
const FEED_LIFE_MS = 6000;
const KIND_LABEL: Record<string, string> = {
  minion: 'Lính', monster: 'Quái', boss: 'Boss', herald: 'Sứ giả', tower: 'Trụ', nexus: 'Nhà chính', summon: 'Triệu hồi', hero: 'Tướng',
};

function snapshotPhase(): string | undefined {
  return frame.snap?.phase;
}

interface FeedLine { text: Phaser.GameObjects.Text; born: number }

/** HUD in its own scene (fixed camera): FPS/ping, death screen with respawn countdown, kill feed. */
export class HudScene extends Phaser.Scene {
  private text!: Phaser.GameObjects.Text;
  private net!: GameNet;
  private grey!: Phaser.GameObjects.Rectangle;
  private deadTitle!: Phaser.GameObjects.Text;
  private deadCount!: Phaser.GameObjects.Text;
  private bar!: SkillBar;
  private readonly feed: FeedLine[] = [];
  private banner!: Phaser.GameObjects.Text;
  private bannerQueue: { text: string; color: string }[] = [];
  private bannerAt = -1e9;
  private levelText!: Phaser.GameObjects.Text;
  private levelAt = -1e9;
  private endShade!: Phaser.GameObjects.Rectangle;
  private endTitle!: Phaser.GameObjects.Text;
  private endSub!: Phaser.GameObjects.Text;
  private offs: (() => void)[] = [];
  private pause!: PauseMenu;
  private endBtn!: ButtonHandle;
  private levelRing: Phaser.GameObjects.Graphics | null = null;
  private readonly names = new Map<string, { name: string; team: 'blue' | 'red' }>();
  private map!: MapDef;
  private items!: ItemBar;
  private shop!: ShopPanel;
  private board!: Scoreboard;
  private minimap!: Minimap;
  private recallG!: Phaser.GameObjects.Graphics;
  private recallText!: Phaser.GameObjects.Text;
  private connShade!: Phaser.GameObjects.Rectangle;
  private connText!: Phaser.GameObjects.Text;
  private connBtn!: ButtonHandle;
  private conn: ConnState = 'connected';
  private rosterKey = '';

  constructor() {
    super('Hud');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    this.map = this.registry.get('map') as MapDef;
    const style = { fontFamily: 'monospace', fontSize: '14px', color: '#e5e7eb', stroke: '#000000', strokeThickness: 3 };
    this.text = this.add.text(8, 8, '', style).setScrollFactor(0).setDepth(10);

    this.grey = this.add.rectangle(0, 0, 10, 10, 0x6b7280, 0.55).setOrigin(0, 0).setDepth(1).setVisible(false);
    this.deadTitle = this.add
      .text(0, 0, 'BẠN ĐÃ BỊ HẠ GỤC', { ...style, fontSize: '36px', color: '#fca5a5', strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(2)
      .setVisible(false);
    this.deadCount = this.add
      .text(0, 0, '', { ...style, fontSize: '24px', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(2)
      .setVisible(false);

    this.banner = this.add.text(0, 0, '', { ...style, fontSize: '26px', strokeThickness: 6 }).setOrigin(0.5).setDepth(4).setVisible(false);
    this.levelText = this.add.text(0, 0, 'Lên cấp!', { ...style, fontSize: '30px', color: '#fde047', fontStyle: 'bold', strokeThickness: 6 }).setOrigin(0.5).setDepth(4).setVisible(false);
    this.endShade = this.add.rectangle(0, 0, 10, 10, 0x000000, 0.6).setOrigin(0, 0).setDepth(6).setVisible(false);
    this.endTitle = this.add.text(0, 0, '', { ...style, fontSize: '64px', fontStyle: 'bold', strokeThickness: 8 }).setOrigin(0.5).setDepth(7).setVisible(false);
    this.endSub = this.add.text(0, 0, '', { ...style, fontSize: '20px' }).setOrigin(0.5).setDepth(7).setVisible(false);
    const off = this.net.on('death', (ev) => this.onDeath(ev));
    this.offs.push(
      this.net.on('announce', (ev) => {
        const b = bannerFor(ev, frame.snap?.local?.team ?? this.net.team, (id) => this.labelOf(id).label);
        if (b) this.bannerQueue.push(b);
        while (this.bannerQueue.length > 4) this.bannerQueue.shift();
      }),
      this.net.on('levelUp', (ev) => {
        if (ev.heroId === frame.snap?.local?.id) this.levelAt = this.time.now;
      }),
    );
    this.bar = new SkillBar(this, this.net);
    this.shop = new ShopPanel(this, this.net, this.map);
    this.items = new ItemBar(this, this.map, () => this.shop.toggle(frame.snap?.local ?? null));
    this.board = new Scoreboard(this);
    this.minimap = new Minimap(this, this.map, this.scene.get('Game'));
    this.recallG = this.add.graphics().setDepth(4);
    this.recallText = this.add.text(0, 0, '', { ...style, fontSize: '14px', color: '#bfdbfe' }).setOrigin(0.5).setDepth(4).setVisible(false);
    this.connShade = this.add.rectangle(0, 0, 10, 10, 0x000000, 0.7).setOrigin(0, 0).setDepth(12).setVisible(false).setInteractive();
    this.connText = this.add.text(0, 0, '', { ...style, fontSize: '30px', color: '#fde047', strokeThickness: 6 }).setOrigin(0.5).setDepth(13).setVisible(false);
    this.connBtn = makeButton(this, 0, 0, 240, 48, 'Về menu', () => leaveToMenu(this), { primary: true, size: 22 });
    for (const o of [this.connBtn.box, this.connBtn.text]) o.setDepth(13).setVisible(false);
    this.conn = this.net.connection ?? 'connected';
    this.offs.push(
      this.net.onConnectionChange((st) => { this.conn = st; }),
      this.net.on('shop', (ev) => this.onShop(ev)),
    );
    const toggleShop = (): void => { if (!this.endShown()) this.shop.toggle(frame.snap?.local ?? null); };
    const closeShop = (): void => this.shop.close();
    const onBoard = (on: boolean): void => this.board.show(on && !this.endShown());
    this.game.events.on(HUD_EVENTS.toggleShop, toggleShop);
    this.game.events.on(HUD_EVENTS.closeShop, closeShop);
    this.game.events.on(HUD_EVENTS.scoreboard, onBoard);
    this.pause = new PauseMenu(this, () => leaveToMenu(this));
    const onTogglePause = (): void => { if (snapshotPhase() !== 'ended') this.pause.toggle(); };
    this.game.events.on('toggle-pause', onTogglePause);
    this.endBtn = makeButton(this, 0, 0, 240, 48, 'Về menu', () => leaveToMenu(this), { primary: true, size: 22 });
    for (const o of [this.endBtn.box, this.endBtn.text]) o.setDepth(8).setVisible(false);
    this.events.once('shutdown', () => {
      off();
      for (const o of this.offs) o();
      this.offs = [];
      this.bar.destroy();
      this.items.destroy();
      this.shop.destroy();
      this.board.destroy();
      this.minimap.destroy();
      this.game.events.off(HUD_EVENTS.toggleShop, toggleShop);
      this.game.events.off(HUD_EVENTS.closeShop, closeShop);
      this.game.events.off(HUD_EVENTS.scoreboard, onBoard);
      uiState.shopOpen = false;
      this.game.events.off('toggle-pause', onTogglePause);
      this.pause.destroy();
    });
  }

  private endShown(): boolean {
    return frame.snap?.phase === 'ended';
  }

  private onShop(ev: ShopEvent): void {
    const item = getItem(ev.itemId);
    const name = item?.name ?? ev.itemId;
    const text = !ev.ok
      ? shopFailText(ev.reason)
      : ev.action === 'buy' ? `Đã mua ${name}` : `Đã bán ${name} (+${sellValue(ev.itemId)} vàng)`;
    this.items.message(text, ev.ok);
    this.shop.message(text, ev.ok);
  }

  /** Kill-feed names come from the roster (covers enemies hidden by fog), then from visible heroes. */
  private refreshNames(snap: Snapshot | null): void {
    if (!snap) return;
    const roster = snap.roster ?? [];
    const key = roster.map((r) => `${r.id}:${r.name}:${r.isBot ? 1 : 0}`).join('|');
    if (key !== this.rosterKey) {
      this.rosterKey = key;
      for (const [id, v] of nameIndex(roster)) this.names.set(id, { name: v.name, team: v.team });
    }
    for (const hero of snap.heroes) if (!this.names.has(hero.id)) this.names.set(hero.id, { name: hero.name, team: hero.team as Team });
  }

  private updateRecall(snap: Snapshot | null, w: number, h: number): void {
    const g = this.recallG;
    g.clear();
    const me = snap?.local;
    const p = me && !me.dead && snap ? recallProgress(me.recallStartAt, me.recallEndsAt, snap.timeMs) : -1;
    this.recallText.setVisible(p >= 0);
    if (p < 0 || !me || !snap) return;
    const bw = 240;
    const x = w / 2 - bw / 2;
    const y = Math.round(h * 0.6);
    g.fillStyle(0x000000, 0.75).fillRect(x - 3, y - 3, bw + 6, 18);
    g.fillStyle(0xbfdbfe, 1).fillRect(x, y, Math.round(bw * p), 12);
    g.fillStyle(0xffffff, 0.35).fillRect(x, y, Math.round(bw * p), 4);
    g.lineStyle(2, 0x93c5fd, 1).strokeRect(x - 3, y - 3, bw + 6, 18);
    const left = Math.max(0, ((me.recallEndsAt ?? 0) - snap.timeMs) / 1000);
    this.recallText.setPosition(w / 2, y - 14).setText(`Đang về nhà... ${left.toFixed(1)}s (di chuyển / ra chiêu để hủy)`);
  }

  private updateConn(w: number, h: number): void {
    const on = this.conn !== 'connected';
    this.connShade.setVisible(on).setSize(w, h);
    this.connText.setVisible(on).setPosition(w / 2, h / 2 - 20);
    const closed = this.conn === 'closed';
    for (const o of [this.connBtn.box, this.connBtn.text]) o.setVisible(on && closed);
    if (on) this.connText.setText(closed ? 'Mất kết nối' : 'Đang kết nối lại…');
    if (on && closed) this.connBtn.setPos(w / 2, h / 2 + 50);
  }

  private labelOf(id: string | undefined): { label: string; team: 'blue' | 'red' | null } {
    if (!id) return { label: '?', team: null };
    const h = this.names.get(id);
    if (h) return { label: h.name, team: h.team };
    const u = frame.snap?.units.find((x) => x.id === id);
    if (u) return { label: KIND_LABEL[u.kind] ?? u.kind, team: u.team === 'neutral' ? null : u.team };
    return { label: '?', team: null };
  }

  private onDeath(ev: DeathEvent): void {
    if (ev.unitKind !== 'hero') return;
    const victim = this.labelOf(ev.unitId);
    const killer = this.labelOf(ev.killerId);
    const localId = frame.snap?.local?.id;
    const mine = ev.unitId === localId || ev.killerId === localId;
    const line = this.add
      .text(0, 0, `${killer.label}  x  ${victim.label}`, {
        fontFamily: 'monospace', fontSize: '15px', color: killer.team ? css(TEAM_COLOR[killer.team]) : '#e5e7eb',
        stroke: '#000000', strokeThickness: 4,
        backgroundColor: mine ? '#78350f' : undefined,
        padding: { x: 6, y: 2 },
      })
      .setOrigin(1, 0)
      .setDepth(3);
    this.feed.push({ text: line, born: this.time.now });
    while (this.feed.length > FEED_MAX) this.feed.shift()?.text.destroy();
  }

  /** One banner at a time, 3 s each (fade in/out), center-top of the screen. */
  private updateBanner(now: number, w: number, h: number): void {
    const BANNER_MS = 3000;
    if (now - this.bannerAt >= BANNER_MS) {
      const next = this.bannerQueue.shift();
      if (next) {
        this.bannerAt = now;
        this.banner.setText(next.text).setColor(next.color);
      }
    }
    const age = now - this.bannerAt;
    const on = age >= 0 && age < BANNER_MS;
    this.banner.setVisible(on).setPosition(w / 2, h * 0.2);
    if (on) {
      const a = Math.min(1, age / 250, (BANNER_MS - age) / 400);
      this.banner.setAlpha(Math.max(0, a)).setScale(1 + (1 - Math.min(1, age / 250)) * 0.3);
    }
  }

  /** "Lên cấp!" text rising above the skill bar plus an expanding ring of light. */
  private updateLevelUp(now: number, w: number, h: number, show: boolean): void {
    const LIFE = 1800;
    const age = now - this.levelAt;
    const on = show && age >= 0 && age < LIFE;
    this.levelText.setVisible(on);
    this.levelRing?.clear();
    if (!on) return;
    const k = age / LIFE;
    const cx = w / 2;
    const cy = h - 150;
    this.levelText.setPosition(cx, cy - 40 * k).setAlpha(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
    if (!this.levelRing) this.levelRing = this.add.graphics().setDepth(3);
    const e = 1 - (1 - k) * (1 - k);
    this.levelRing.lineStyle(4, 0xfde047, 1 - k).strokeEllipse(cx, h - 70, 120 + 380 * e, 30 + 90 * e);
    this.levelRing.lineStyle(2, 0xffffff, (1 - k) * 0.8).strokeEllipse(cx, h - 70, 60 + 200 * e, 16 + 50 * e);
  }

  /** Victory / defeat overlay once the server phase is 'ended'. */
  private updateEnd(snap: Snapshot | null, w: number, h: number): void {
    const ended = snap?.phase === 'ended';
    this.endShade.setVisible(ended).setSize(w, h);
    this.endTitle.setVisible(ended).setPosition(w / 2, h / 2 - 20);
    this.endSub.setVisible(ended).setPosition(w / 2, h / 2 + 40);
    for (const o of [this.endBtn.box, this.endBtn.text]) o.setVisible(ended);
    if (ended) this.endBtn.setPos(w / 2, h / 2 + 110);
    if (ended && this.pause.open) this.pause.destroy();
    if (!ended || !snap) return;
    const myTeam = snap.local?.team ?? this.net.team;
    const win = snap.winner !== '' && snap.winner === myTeam;
    this.endTitle.setText(win ? 'CHIẾN THẮNG' : 'THẤT BẠI').setColor(win ? '#fde047' : '#fca5a5');
    this.endSub.setText(win ? 'Nhà chính địch đã bị phá hủy' : 'Nhà chính của bạn đã bị phá hủy');
  }

  override update(): void {
    const snap = frame.snap;
    const w = this.scale.width;
    const h = this.scale.height;
    const fps = Math.round(this.game.loop.actualFps);
    this.text.setText(`FPS ${fps}  Ping ${Math.round(this.net.pingMs)} ms${audioSettings.data.muted ? '  [Tắt tiếng - M]' : ''}`);

    this.refreshNames(snap);

    this.bar.update(snap, w, h);
    this.items.update(snap?.local ?? null, w, h);
    this.shop.update(snap?.local ?? null);
    this.board.update(snap, w, h);
    this.minimap.update(snap, w, h);
    this.updateRecall(snap, w, h);
    this.updateConn(w, h);

    const local = snap?.local;
    const dead = !!local?.dead;
    this.grey.setVisible(dead).setSize(w, h);
    this.deadTitle.setVisible(dead).setPosition(w / 2, h / 2 - 30);
    this.deadCount.setVisible(dead).setPosition(w / 2, h / 2 + 20);
    if (dead && local && snap) {
      const sec = Math.max(0, Math.ceil((local.respawnAt - snap.timeMs) / 1000));
      this.deadCount.setText(`Hồi sinh sau ${sec}s`);
    }

    const now = this.time.now;
    this.updateBanner(now, w, h);
    this.updateLevelUp(now, w, h, !!local && !dead);
    this.updateEnd(snap, w, h);
    for (let i = this.feed.length - 1; i >= 0; i--) {
      const f = this.feed[i]!;
      if (now - f.born > FEED_LIFE_MS) {
        f.text.destroy();
        this.feed.splice(i, 1);
      }
    }
    this.feed.forEach((f, i) => {
      f.text.setPosition(w - 10, 36 + i * 24);
      const age = now - f.born;
      f.text.setAlpha(age > FEED_LIFE_MS - 1000 ? (FEED_LIFE_MS - age) / 1000 : 1);
    });
  }
}
