import Phaser from 'phaser';
import { HEROES, MAX_LEVEL } from '@rift/shared';
import type { GameNet, Snapshot } from '../net';
import { uiState } from '../input/castSettings';
import { uiPoint } from '../render/display';
import { PAL, label, makeButton, type ButtonHandle } from './widgets';

const W = 256;
const X = 8;
/** Below the FPS and cast-mode lines. */
const Y = 54;
const PAD = 10;
const HEAD = 30;
const LV_W = (W - PAD * 2) / MAX_LEVEL;

/** Next / previous id in `ids`, wrapping around (first one when `cur` is unknown). */
function cycleId(ids: readonly string[], cur: string, step: 1 | -1): string {
  const i = ids.indexOf(cur);
  if (i < 0) return ids[0] ?? '';
  return ids[(i + step + ids.length) % ids.length]!;
}

/**
 * Practice room controls (top left): own / enemy level, enemy hero, its behaviour, waves. Only sends
 * requests; what it shows comes back from the server state (Snapshot.practice, roster).
 */
export class PracticePanel {
  private readonly root: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.Rectangle;
  private readonly fold: ButtonHandle;
  private readonly myLevels: ButtonHandle[];
  private readonly foeLevels: ButtonHandle[];
  private readonly foeName: Phaser.GameObjects.Text;
  private readonly fight: ButtonHandle;
  private readonly minions: ButtonHandle;
  private readonly bodyH: number;
  private open = true;
  private over = false;
  private foeHero = '';
  private isFighting = false;
  private hasMinions = false;
  private key = '';

  constructor(private readonly scene: Phaser.Scene, private readonly net: GameNet) {
    const send = net.practice?.bind(net) ?? ((): void => undefined);
    const ids = Object.keys(HEROES).sort();
    const cx = W / 2;
    const inner = W - PAD * 2;
    this.bg = scene.add.rectangle(0, 0, W, HEAD, PAL.panel, 0.9).setOrigin(0, 0).setStrokeStyle(2, PAL.border);
    this.body = scene.add.container(0, HEAD);
    this.fold = makeButton(scene, W - 40, HEAD / 2, 64, 22, 'Ẩn', () => { this.open = !this.open; this.layout(); }, { size: 12 });
    this.root = scene.add.container(X, Y, [this.bg, label(scene, PAD, HEAD / 2, 'Huấn luyện', 15, '#fde047', [0, 0.5]), ...this.fold.objs, this.body]).setDepth(9);

    let y = 12;
    const caption = (text: string): Phaser.GameObjects.Text => {
      const t = label(scene, PAD, y, text, 12, PAL.dim, [0, 0.5]);
      this.body.add(t);
      return t;
    };
    const levelRow = (who: 'me' | 'enemy'): ButtonHandle[] => {
      const row = Array.from({ length: MAX_LEVEL }, (_, i) =>
        makeButton(scene, PAD + LV_W * (i + 0.5), y, LV_W - 3, 24, String(i + 1), () => send({ type: 'level', who, level: i + 1 }), { size: 12 }));
      for (const b of row) this.body.add(b.objs);
      return row;
    };
    const wide = (text: string, onClick: () => void): ButtonHandle => {
      const b = makeButton(scene, cx, y, inner, 26, text, onClick, { size: 13 });
      this.body.add(b.objs);
      y += 32;
      return b;
    };

    caption('Cấp của bạn');
    y += 22;
    this.myLevels = levelRow('me');
    y += 28;
    caption('Cấp của địch');
    y += 22;
    this.foeLevels = levelRow('enemy');
    y += 32;
    const step = (d: 1 | -1): void => send({ type: 'enemyHero', heroId: cycleId(ids, this.foeHero, d) });
    const prev = makeButton(scene, PAD + 15, y, 30, 26, '<', () => step(-1), { size: 14 });
    const next = makeButton(scene, W - PAD - 15, y, 30, 26, '>', () => step(1), { size: 14 });
    this.foeName = label(scene, cx, y, '', 14, '#fca5a5');
    this.body.add([...prev.objs, ...next.objs, this.foeName]);
    y += 32;
    this.fight = wide('', () => send({ type: 'fight', on: !this.isFighting }));
    this.minions = wide('', () => send({ type: 'minions', on: !this.hasMinions }));
    wide('Gọi địch tới đây', () => send({ type: 'bring' }));
    wide('Đầy máu, hồi chiêu cả hai', () => send({ type: 'restore' }));
    y -= 8;
    caption('Đồ miễn phí, mua ở mọi nơi: phím P');
    this.bodyH = y + 12;
    this.layout();
  }

  private layout(): void {
    this.body.setVisible(this.open);
    this.fold.setLabel(this.open ? 'Ẩn' : 'Mở');
    this.bg.setSize(W, HEAD + (this.open ? this.bodyH : 0));
  }

  update(snap: Snapshot | null): void {
    const me = snap?.local;
    const show = !!snap?.practice && !!me && snap.phase !== 'ended';
    this.root.setVisible(show);
    this.setOver(show && this.pointerInside());
    if (!show || !snap?.practice || !me) return;
    const foe = snap.roster?.find((r) => r.team !== me.team);
    this.isFighting = snap.practice.fight;
    this.hasMinions = snap.practice.minions;
    this.foeHero = foe?.heroId ?? '';
    const key = `${me.level}|${foe?.level}|${this.foeHero}|${this.isFighting}|${this.hasMinions}`;
    if (key === this.key) return;
    this.key = key;
    mark(this.myLevels, me.level);
    mark(this.foeLevels, foe?.level ?? 0);
    this.foeName.setText(`Địch: ${HEROES[this.foeHero]?.name ?? '?'}`);
    this.fight.setLabel(this.isFighting ? 'Địch: đánh như bot' : 'Địch: đứng yên');
    this.minions.setLabel(this.hasMinions ? 'Lính: bật' : 'Lính: tắt');
  }

  /** Clicks on the panel must not become attacks in the world. */
  private setOver(over: boolean): void {
    if (over === this.over) return;
    this.over = over;
    uiState.overUi = over;
  }

  private pointerInside(): boolean {
    const p = uiPoint(this.scene.input.activePointer);
    return p.x >= X && p.x <= X + W && p.y >= Y && p.y <= Y + this.bg.height;
  }

  destroy(): void {
    this.setOver(false);
    this.root.destroy();
  }
}

function mark(row: readonly ButtonHandle[], level: number): void {
  row.forEach((b, i) => {
    const on = i + 1 === level;
    b.box.setStrokeStyle(2, on ? PAL.accent : PAL.border);
    b.text.setColor(on ? '#fde047' : PAL.text);
  });
}
