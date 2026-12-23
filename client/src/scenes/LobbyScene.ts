import Phaser from 'phaser';
import { HEROES, TEAM_SIZE, type Team } from '@rift/shared';
import { audio } from '../audio';
import type { GameNet, RosterEntry } from '../net';
import { TEAM_COLOR, css } from '../render/colors';
import { Backdrop } from '../ui/backdrop';
import { label, makeButton, makePanel, PAL } from '../ui/widgets';
import { useUiCamera, viewSize } from '../render/display';
import { leaveToMenu } from './flow';

const TEAM_NAME: Record<Team, string> = { blue: 'Đội Xanh', red: 'Đội Đỏ' };

/**
 * Custom room lobby (phase 'lobby'): shows the room code to share, both teams, and lets the host
 * add / remove bots and start. Moves on to the match as soon as the server phase leaves 'lobby'.
 */
export class LobbyScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private root: Phaser.GameObjects.Container | null = null;
  private net!: GameNet;
  /** Rebuild the UI only when what it shows changes. */
  private sig = '';
  private fillBots = true;
  private copied = false;
  private offConn: (() => void) | null = null;

  constructor() {
    super('Lobby');
  }

  create(): void {
    useUiCamera(this);
    audio.install();
    audio.playMusic('menu');
    this.net = this.registry.get('net') as GameNet;
    this.sig = '';
    this.copied = false;
    this.backdrop = new Backdrop(this);
    const onResize = (): void => this.build();
    this.scale.on('resize', onResize);
    this.input.keyboard!.on('keydown-ESC', () => this.leave());
    this.offConn = this.net.onConnectionChange((st) => {
      if (st !== 'closed') return;
      this.registry.set('menuNotice', 'Mất kết nối tới phòng.');
      leaveToMenu(this);
    });
    this.events.once('shutdown', () => {
      this.scale.off('resize', onResize);
      this.offConn?.();
      this.offConn = null;
      this.backdrop.destroy();
      this.root = null;
    });
  }

  private leave(): void {
    audio.play('uiBack');
    leaveToMenu(this);
  }

  private roster(): RosterEntry[] {
    return [...(this.net.snapshot().roster ?? [])];
  }

  private isHost(): boolean {
    return this.net.snapshot().hostId === this.net.sessionId;
  }

  private build(): void {
    this.root?.destroy();
    const { width: w, height: h } = viewSize(this);
    this.backdrop.resize(w, h);
    const root = this.add.container(0, 0);
    this.root = root;
    const cx = w / 2;
    const host = this.isHost();
    const roster = this.roster();

    root.add(label(this, cx, 40, 'PHÒNG CHỜ', 28, '#fde047'));
    root.add(label(this, cx, 86, `Mã phòng: ${this.net.roomId}`, 34, '#ffffff').setName('room-code'));
    const copy = makeButton(this, cx + 230, 86, 120, 36, this.copied ? 'Đã chép' : 'Chép mã', () => this.copyCode(), { size: 15 });
    root.add(copy.objs);
    root.add(label(this, cx, 122, 'Gửi mã này cho bạn bè: Menu → Chơi cùng bạn → nhập mã → Vào phòng', 14, PAL.dim));

    // Two team columns.
    const colW = Math.min(380, Math.floor((w - 80) / 2));
    const top = 160;
    const rowH = 38;
    (['blue', 'red'] as const).forEach((team, i) => {
      const x = cx + (i === 0 ? -1 : 1) * (colW / 2 + 12);
      const members = roster.filter((r) => r.team === team);
      const panelH = 60 + TEAM_SIZE * rowH + (host ? 54 : 0);
      root.add(makePanel(this, x, top + panelH / 2, colW, panelH).setStrokeStyle(3, TEAM_COLOR[team]));
      root.add(label(this, x, top + 22, `${TEAM_NAME[team]}  (${members.length}/${TEAM_SIZE})`, 18, css(TEAM_COLOR[team])));
      for (let s = 0; s < TEAM_SIZE; s++) {
        const y = top + 60 + s * rowH;
        const m = members[s];
        const text = m ? this.rowText(m) : '— trống —';
        const color = !m ? PAL.dim : m.isLocal ? '#fde047' : m.isBot ? '#a5b4fc' : PAL.text;
        root.add(label(this, x - colW / 2 + 16, y, text, 16, color, [0, 0.5]));
      }
      if (host) {
        const by = top + panelH - 30;
        const hasBot = members.some((m) => m.isBot);
        const full = members.length >= TEAM_SIZE;
        const add = makeButton(this, x - 70, by, 120, 34, '+ Bot', () => this.net.lobby?.({ type: 'addBot', team }), { size: 15 });
        const rem = makeButton(this, x + 70, by, 120, 34, '− Bot', () => this.net.lobby?.({ type: 'removeBot', team }), { size: 15 });
        add.setEnabled(!full);
        rem.setEnabled(hasBot);
        root.add([...add.objs, ...rem.objs]);
      }
    });

    const local = roster.find((r) => r.isLocal);
    let y = top + 60 + TEAM_SIZE * rowH + (host ? 54 : 0) + 40;
    if (local) {
      const other: Team = local.team === 'blue' ? 'red' : 'blue';
      const otherHumans = roster.filter((r) => r.team === other && !r.isBot).length;
      // same rule as the server: no hero twice among the players of a team (a bot just gets another hero)
      const taken = roster.some((r) => r.team === other && !r.isBot && r.heroId === local.heroId);
      const text = taken ? `${TEAM_NAME[other]} đã có ${HEROES[local.heroId]?.name ?? local.heroId}` : `Chuyển sang ${TEAM_NAME[other]}`;
      const sw = makeButton(this, cx, y, 300, 40, text, () => this.net.lobby?.({ type: 'setTeam', team: other }), { size: 16 });
      sw.setEnabled(!taken && otherHumans < TEAM_SIZE);
      root.add(sw.objs);
      y += 56;
    }

    if (host) {
      const fill = makeButton(this, cx, y, 360, 40, `Bot lấp chỗ trống khi bắt đầu: ${this.fillBots ? 'BẬT' : 'TẮT'}`, () => {
        this.fillBots = !this.fillBots;
        this.time.delayedCall(0, () => this.build());
      }, { size: 15 });
      root.add(fill.objs);
      y += 60;
      const start = makeButton(this, cx, y, 260, 52, 'Bắt đầu', () => this.net.lobby?.({ type: 'start', fillBots: this.fillBots }), { primary: true, size: 22 });
      root.add(start.objs);
    } else {
      root.add(label(this, cx, y + 20, 'Đang chờ chủ phòng bắt đầu...', 18, '#c4b5fd'));
    }

    const back = makeButton(this, 100, h - 36, 160, 44, 'Rời phòng', () => this.leave(), { size: 18 });
    root.add(back.objs);
  }

  private rowText(m: RosterEntry): string {
    const hero = HEROES[m.heroId]?.name ?? m.heroId;
    const tags: string[] = [];
    if (m.isBot) tags.push('bot');
    if (m.isLocal) tags.push('bạn');
    if (m.sessionId && m.sessionId === this.net.snapshot().hostId) tags.push('chủ phòng');
    const name = m.isBot ? hero : `${m.name} – ${hero}`;
    return tags.length ? `${name}  (${tags.join(', ')})` : name;
  }

  private copyCode(): void {
    const code = this.net.roomId;
    void navigator.clipboard?.writeText(code).then(
      () => {
        this.copied = true;
        this.time.delayedCall(0, () => this.build());
      },
      () => undefined,
    );
  }

  override update(_t: number, dt: number): void {
    this.backdrop.update(dt);
    const snap = this.net.snapshot();
    if (snap.phase === 'playing' || snap.phase === 'ended') {
      this.scene.start('Game');
      return;
    }
    const sig = `${snap.hostId}|${this.fillBots}|${(snap.roster ?? []).map((r) => `${r.id}:${r.heroId}:${r.team}:${r.isBot}:${r.name}`).join(',')}`;
    if (sig !== this.sig) {
      this.sig = sig;
      this.build();
    }
  }
}
