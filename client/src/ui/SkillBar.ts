import Phaser from 'phaser';
import { viewSize } from '../render/display';
import { SKILL_MAX_RANK, ULT_UNLOCK_LEVELS, type CastFailReason, type HeroDef, type SkillSlot } from '@rift/shared';
import type { GameNet, HeroView, Snapshot } from '../net';
import { castSettings, uiState } from '../input/castSettings';
import { WORLD_COLOR, shade } from '../render/colors';
import { defOf } from '../render/heroInfo';
import { cooldownAt, describeSkill } from './skillText';

const S = 58;
const GAP = 10;
const PS = 38;
const BAR_W = 260;
const BAR_H = 14;
const SHAKE_MS = 320;
const MSG_MS = 1200;
const SLOTS: readonly SkillSlot[] = [1, 2, 3];

const FAIL_TEXT: Record<CastFailReason, string> = {
  cooldown: 'Đang hồi chiêu', notLearned: 'Chưa học chiêu', silenced: 'Đang bị câm lặng', stunned: 'Đang bị choáng',
  rooted: 'Đang bị trói', noTarget: 'Không có mục tiêu', dead: 'Đã bị hạ gục', busy: 'Đang bận',
};

const STYLE = { fontFamily: 'monospace', fontSize: '12px', color: '#f9fafb', stroke: '#000000', strokeThickness: 3 };

/** Points of the part of a square (half-size `h`) swept between two angles, for the cooldown overlay. */
function sweepPoints(cx: number, cy: number, h: number, a0: number, a1: number): Phaser.Math.Vector2[] {
  const pts = [new Phaser.Math.Vector2(cx, cy)];
  const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 48));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const t = h / Math.max(Math.abs(c), Math.abs(s));
    pts.push(new Phaser.Math.Vector2(cx + c * t, cy + s * t));
  }
  return pts;
}

/** Whether the next rank of `slot` can be bought now (visual hint only; the server validates). */
export function canLevel(slot: SkillSlot, rank: number, level: number, points: number): boolean {
  if (points <= 0 || rank >= SKILL_MAX_RANK[slot]) return false;
  if (slot === 3) return level >= (ULT_UNLOCK_LEVELS[rank] ?? 99);
  return true;
}

/** Bottom-center HUD: own hp + shield, passive, 3 skill slots, tooltips and cast-fail feedback. */
export class SkillBar {
  private readonly root: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly keyText: Phaser.GameObjects.Text[] = [];
  private readonly nameText: Phaser.GameObjects.Text[] = [];
  private readonly cdText: Phaser.GameObjects.Text[] = [];
  private readonly plusText: Phaser.GameObjects.Text[] = [];
  private readonly passiveText: Phaser.GameObjects.Text;
  private readonly hpText: Phaser.GameObjects.Text;
  private readonly lvText: Phaser.GameObjects.Text;
  private readonly goldText: Phaser.GameObjects.Text;
  private readonly xpText: Phaser.GameObjects.Text;
  private readonly buffText: Phaser.GameObjects.Text[] = [];
  private readonly msgText: Phaser.GameObjects.Text;
  private readonly modeText: Phaser.GameObjects.Text;
  private readonly tipBg: Phaser.GameObjects.Graphics;
  private readonly tipText: Phaser.GameObjects.Text;
  private readonly zones: Phaser.GameObjects.Zone[] = [];
  private readonly plusZones: Phaser.GameObjects.Zone[] = [];
  private passiveZone: Phaser.GameObjects.Zone;
  private readonly shakeAt: number[] = [-1e9, -1e9, -1e9];
  private msgAt = -1e9;
  /** 0 = none, 1..3 = skill slot, 4 = passive. */
  private hover = 0;
  private ox = 0;
  private oy = 0;
  private lastTip = '';
  private readonly off: () => void;

  constructor(private readonly scene: Phaser.Scene, private readonly net: GameNet) {
    this.g = scene.add.graphics();
    this.tipBg = scene.add.graphics();
    this.tipText = scene.add.text(0, 0, '', { ...STYLE, wordWrap: { width: 290 }, strokeThickness: 0, lineSpacing: 3 }).setOrigin(0, 1);
    const items: Phaser.GameObjects.GameObject[] = [this.g];
    for (let i = 0; i < 3; i++) {
      this.keyText.push(scene.add.text(0, 0, String(i + 1), { ...STYLE, fontSize: '13px', fontStyle: 'bold' }).setOrigin(0, 0));
      this.nameText.push(scene.add.text(0, 0, '', { ...STYLE, fontSize: '11px' }).setOrigin(0.5));
      this.cdText.push(scene.add.text(0, 0, '', { ...STYLE, fontSize: '20px', fontStyle: 'bold', strokeThickness: 4 }).setOrigin(0.5));
      this.plusText.push(scene.add.text(0, 0, '+', { ...STYLE, fontSize: '14px', color: '#111827', stroke: '#111827', strokeThickness: 0, fontStyle: 'bold' }).setOrigin(0.5));
    }
    this.passiveText = scene.add.text(0, 0, 'N', { ...STYLE, fontSize: '14px', fontStyle: 'bold' }).setOrigin(0.5);
    this.hpText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '11px' }).setOrigin(0.5);
    this.lvText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '13px', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.goldText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '14px', color: '#fde047', fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.xpText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '10px', color: '#c4b5fd', strokeThickness: 2 }).setOrigin(0, 0.5);
    for (let i = 0; i < 2; i++) this.buffText.push(scene.add.text(0, 0, '', { ...STYLE, fontSize: '12px' }).setOrigin(0, 0.5).setVisible(false));
    this.msgText = scene.add.text(0, 0, '', { ...STYLE, fontSize: '14px', color: '#fca5a5', strokeThickness: 4 }).setOrigin(0.5, 1);
    this.modeText = scene.add.text(8, 30, '', { ...STYLE, fontSize: '13px', color: '#fde68a' }).setDepth(10);
    items.push(...this.keyText, ...this.nameText, ...this.cdText, ...this.plusText, this.passiveText, this.hpText, this.lvText, this.goldText, this.xpText, ...this.buffText, this.msgText);
    this.root = scene.add.container(0, 0, items).setDepth(5);
    this.tipBg.setDepth(20);
    this.tipText.setDepth(21);

    const mkZone = (w: number, h: number, onOver: () => void, onDown?: () => void): Phaser.GameObjects.Zone => {
      const z = scene.add.zone(0, 0, w, h).setOrigin(0.5).setInteractive({ useHandCursor: !!onDown });
      z.on('pointerover', () => { uiState.overUi = true; onOver(); });
      z.on('pointerout', () => { uiState.overUi = false; this.hover = 0; });
      if (onDown) z.on('pointerdown', onDown);
      return z;
    };
    SLOTS.forEach((slot, i) => this.zones.push(mkZone(S, S, () => { this.hover = slot; })));
    this.passiveZone = mkZone(PS, PS, () => { this.hover = 4; });
    SLOTS.forEach((slot, i) => {
      const z = mkZone(24, 24, () => { this.hover = slot; }, () => this.net.levelSkill(slot));
      z.setVisible(false);
      this.plusZones.push(z);
      void i;
    });
    this.off = net.on('castFailed', (ev) => {
      this.shakeAt[ev.slot - 1] = scene.time.now;
      this.msgAt = scene.time.now;
      this.msgText.setText(FAIL_TEXT[ev.reason] ?? ev.reason);
    });
  }

  destroy(): void {
    this.off();
    uiState.overUi = false;
  }

  private slotX(i: number): number {
    return -((S * 3 + GAP * 2) / 2) + i * (S + GAP) + S / 2;
  }

  update(snap: Snapshot | null, w: number, h: number): void {
    this.ox = Math.round(w / 2);
    this.oy = h - 14;
    this.root.setPosition(this.ox, this.oy);
    this.modeText.setText(`Tung chiêu: ${castSettings.mode === 'quick' ? 'Quick cast' : 'Hold to aim'} (F1)`);
    const g = this.g;
    g.clear();
    const me: HeroView | null = snap?.local ?? null;
    const show = !!me;
    this.root.setVisible(show);
    for (const z of [...this.zones, this.passiveZone]) z.input!.enabled = show;
    if (!me || !snap) {
      this.tipBg.clear();
      this.tipText.setText('');
      this.lastTip = '';
      for (const z of this.plusZones) z.setVisible(false);
      return;
    }
    const def = defOf(me);
    const now = this.scene.time.now;
    const timeMs = snap.timeMs;
    const baseColor = def ? WORLD_COLOR[def.world] : 0x6b7280;

    // Own hp + shield bar above the slots.
    const barY = -S - 10 - BAR_H;
    g.fillStyle(0x000000, 0.7).fillRect(-BAR_W / 2 - 2, barY - 2, BAR_W + 4, BAR_H + 4);
    const frac = me.maxHp > 0 ? Phaser.Math.Clamp(me.hp / me.maxHp, 0, 1) : 0;
    g.fillStyle(frac > 0.3 ? 0x22c55e : 0xef4444, 1).fillRect(-BAR_W / 2, barY, Math.round(BAR_W * frac), BAR_H);
    if (me.shield > 0 && me.maxHp > 0) {
      const sw = Math.round(Math.min(BAR_W - BAR_W * frac, (BAR_W * me.shield) / me.maxHp));
      g.fillStyle(0x93c5fd, 0.95).fillRect(-BAR_W / 2 + Math.round(BAR_W * frac), barY, Math.max(2, sw), BAR_H);
    }
    this.hpText.setPosition(0, barY + BAR_H / 2).setText(
      `${Math.ceil(me.hp)} / ${Math.round(me.maxHp)}${me.shield > 0 ? `  (+${Math.ceil(me.shield)})` : ''}`,
    );
    this.lvText.setPosition(-BAR_W / 2 - 8, barY + BAR_H / 2).setText(`Lv ${me.level}`);

    // XP bar between the hp bar and the slots: progress inside the current level (client only displays).
    const xpY = barY + BAR_H + 2;
    const xpH = 6;
    const xpStart = me.xpLevelStart ?? 0;
    const xpEnd = me.xpLevelEnd ?? 0;
    const maxed = xpEnd <= xpStart;
    const xpFrac = maxed ? 1 : Phaser.Math.Clamp((me.xp - xpStart) / (xpEnd - xpStart), 0, 1);
    g.fillStyle(0x000000, 0.7).fillRect(-BAR_W / 2 - 2, xpY - 1, BAR_W + 4, xpH + 2);
    g.fillStyle(maxed ? 0xfacc15 : 0xa78bfa, 1).fillRect(-BAR_W / 2, xpY, Math.round(BAR_W * xpFrac), xpH);
    this.xpText.setPosition(BAR_W / 2 + 10, xpY + xpH / 2).setText(maxed ? 'XP tối đa' : `XP ${Math.floor(me.xp - xpStart)}/${xpEnd - xpStart}`);

    // Gold: coin + amount right of the hp bar.
    const goldX = BAR_W / 2 + 10;
    const goldY = barY + BAR_H / 2;
    g.fillStyle(0xfacc15, 1).fillCircle(goldX + 6, goldY, 6);
    g.lineStyle(2, 0x92400e, 1).strokeCircle(goldX + 6, goldY, 6);
    this.goldText.setPosition(goldX + 16, goldY).setText(String(Math.floor(me.gold)));

    // Jungle buff timers (red / blue) stacked above the gold.
    const buffs = (me.buffs ?? []).filter((b) => b.endsAt > timeMs);
    this.buffText.forEach((t, i) => {
      const b = buffs[i];
      if (!b) {
        t.setVisible(false);
        return;
      }
      const by = barY - 9 - i * 17;
      const col = b.id === 'red' ? 0xf97316 : 0x38bdf8;
      g.fillStyle(col, 1).fillRect(goldX, by - 6, 12, 12);
      g.lineStyle(1, 0x000000, 1).strokeRect(goldX, by - 6, 12, 12);
      const label = b.id === 'red' ? 'Huyết Hỏa' : 'Tâm Lam';
      t.setVisible(true).setPosition(goldX + 17, by).setText(`${label} ${Math.ceil((b.endsAt - timeMs) / 1000)}s`);
    });

    // Passive (small, left of the slots).
    const px = this.slotX(0) - S / 2 - GAP - PS / 2;
    const py = -PS / 2;
    g.fillStyle(def ? shade(baseColor, 0.55) : 0x374151, 1).fillRect(px - PS / 2, py - PS / 2, PS, PS);
    g.lineStyle(2, 0x000000, 1).strokeRect(px - PS / 2, py - PS / 2, PS, PS);
    g.lineStyle(1, 0xffffff, 0.4).strokeCircle(px, py, 11);
    this.passiveText.setPosition(px, py);
    this.passiveZone.setPosition(this.ox + px, this.oy + py);

    // Skill slots.
    SLOTS.forEach((slot, i) => {
      const skill = def?.skills[i];
      const rank = me.skillRanks?.[i] ?? 0;
      const maxRank = skill?.maxRank ?? SKILL_MAX_RANK[slot];
      const learned = rank > 0;
      const since = now - this.shakeAt[i]!;
      const shaking = since >= 0 && since < SHAKE_MS;
      const cx = this.slotX(i) + (shaking ? Math.sin(since * 0.09) * 4 : 0);
      const cy = -S / 2;
      const x0 = cx - S / 2;
      const y0 = cy - S / 2;

      g.fillStyle(learned ? shade(baseColor, 0.8) : 0x374151, learned ? 1 : 0.92).fillRect(x0, y0, S, S);
      if (learned) g.fillStyle(0xffffff, 0.14).fillRect(x0 + 3, y0 + 3, S - 6, 7);
      else g.fillStyle(0x000000, 0.35).fillRect(x0, y0, S, S);

      // Cooldown sweep + seconds.
      const cdEnd = me.cooldownEnds?.[i] ?? 0;
      const remain = cdEnd - timeMs;
      const cd = this.cdText[i]!;
      if (learned && remain > 0) {
        const total = Math.max(skill ? cooldownAt(skill, rank) : remain, remain);
        const f = Phaser.Math.Clamp(remain / total, 0, 1);
        g.fillStyle(0x000000, 0.62).fillPoints(sweepPoints(cx, cy, S / 2, -Math.PI / 2 + (1 - f) * Math.PI * 2, (Math.PI * 3) / 2), true);
        cd.setVisible(true).setPosition(cx, cy).setText(remain < 1000 ? (remain / 1000).toFixed(1) : String(Math.ceil(remain / 1000)));
      } else {
        cd.setVisible(false);
      }

      // Cast-failed red flash.
      if (shaking) g.fillStyle(0xef4444, 0.55 * (1 - since / SHAKE_MS)).fillRect(x0, y0, S, S);

      const canUp = canLevel(slot, rank, me.level, me.skillPoints ?? 0);
      g.lineStyle(canUp ? 3 : 2, canUp ? 0xfacc15 : this.hover === slot ? 0xffffff : 0x000000, 1).strokeRect(x0, y0, S, S);

      // Rank dots.
      for (let r = 0; r < maxRank; r++) {
        const dx = cx + (r - (maxRank - 1) / 2) * 10;
        g.fillStyle(r < rank ? 0xfde047 : 0x111827, 1).fillCircle(dx, y0 + S - 6, 3);
        g.lineStyle(1, 0x000000, 1).strokeCircle(dx, y0 + S - 6, 3);
      }

      // Labels.
      // Show the level-up key while a point can be spent (Shift+N, also !/@/# on US layouts).
      this.keyText[i]!.setPosition(x0 + 4, y0 + 2).setAlpha(learned || canUp ? 1 : 0.6)
        .setText(canUp ? `Shift+${slot}` : String(slot)).setFontSize(canUp ? 10 : 13);
      const name = skill?.name ?? `Chiêu ${slot}`;
      this.nameText[i]!.setPosition(cx, cy + 12).setText(name.length > 8 ? `${name.slice(0, 7)}.` : name).setAlpha(!learned ? 0.5 : remain > 0 ? 0.55 : 1);

      // "+" badge.
      const pt = this.plusText[i]!;
      const pz = this.plusZones[i]!;
      pt.setVisible(canUp);
      pz.setVisible(canUp);
      if (canUp) {
        const bx = x0 + S - 7;
        const by = y0 + 7;
        g.fillStyle(0xfacc15, 1).fillCircle(bx, by, 9);
        g.lineStyle(2, 0x000000, 1).strokeCircle(bx, by, 9);
        pt.setPosition(bx, by);
        pz.setPosition(this.ox + bx, this.oy + by);
        pz.input!.enabled = true;
      } else {
        pz.input!.enabled = false;
      }
      this.zones[i]!.setPosition(this.ox + this.slotX(i), this.oy + cy);
    });

    // Message line (cast failed reason).
    const msgAge = now - this.msgAt;
    this.msgText.setPosition(0, barY - 6).setAlpha(msgAge >= 0 && msgAge < MSG_MS ? 1 - msgAge / MSG_MS : 0);

    this.drawTooltip(def, me, py);
  }

  private drawTooltip(def: HeroDef | undefined, me: HeroView, passiveY: number): void {
    const bg = this.tipBg;
    if (this.hover === 0 || !def) {
      bg.clear();
      this.tipText.setText('');
      this.lastTip = '';
      return;
    }
    let title: string;
    let lines: string[];
    let anchorX: number;
    if (this.hover === 4) {
      title = `Nội tại: ${def.passive.name}`;
      lines = [def.passive.description];
      anchorX = this.slotX(0) - S / 2 - GAP - PS / 2;
    } else {
      const i = this.hover - 1;
      const sk = def.skills[i]!;
      const rank = me.skillRanks?.[i] ?? 0;
      title = `[${this.hover}] ${sk.name}  (bậc ${rank}/${sk.maxRank})`;
      lines = describeSkill(sk, rank);
      if (rank === 0) lines.push('Chưa học.');
      lines.push(`Nâng chiêu: Shift+${this.hover}`);
      anchorX = this.slotX(i);
    }
    void passiveY;
    const body = `${title}\n${lines.join('\n')}`;
    if (body !== this.lastTip) {
      this.lastTip = body;
      this.tipText.setText(body);
    }
    const pad = 8;
    const tw = this.tipText.width;
    const th = this.tipText.height;
    const sw = viewSize(this.scene).width;
    let x = this.ox + anchorX - tw / 2;
    x = Phaser.Math.Clamp(x, pad + 4, sw - tw - pad - 4);
    const y = this.oy - S - 10 - BAR_H - 26;
    this.tipText.setPosition(Math.round(x), Math.round(y));
    bg.clear();
    bg.fillStyle(0x0b1220, 0.94).fillRoundedRect(x - pad, y - th - pad, tw + pad * 2, th + pad * 2, 6);
    bg.lineStyle(2, 0x6b7280, 1).strokeRoundedRect(x - pad, y - th - pad, tw + pad * 2, th + pad * 2, 6);
  }
}
