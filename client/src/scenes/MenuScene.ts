import Phaser from 'phaser';
import { audio } from '../audio';
import { httpBaseOf, prewarmServer, serverUrl } from '../net';
import { Backdrop } from '../ui/backdrop';
import { hasSavedProfile, loadProfile, NAME_MAX, sanitizeName, saveProfile } from '../ui/profile';
import { FONT, label, makeButton, makePanel, makeSettingsBlock, PAL } from '../ui/widgets';

export type PlayMode = 'bots' | 'online';

/** Main menu: title, player name, "play with bots" / "play online" (both go through hero select), settings. */
export class MenuScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private root: Phaser.GameObjects.Container | null = null;
  private overlay: Phaser.GameObjects.Container | null = null;
  private nameInput: HTMLInputElement | null = null;
  private title!: Phaser.GameObjects.Text;

  constructor() {
    super('Menu');
  }

  create(): void {
    audio.install();
    audio.playMusic('menu');
    // Wake a sleeping free-tier server early (see net/wakeup.ts); no-op after the first call.
    if (!new URLSearchParams(location.search).has('net')) prewarmServer(httpBaseOf(serverUrl()));
    this.backdrop = new Backdrop(this);
    this.nameInput = this.createNameInput();
    this.build();
    const onResize = (): void => this.build();
    this.scale.on('resize', onResize);
    const kb = this.input.keyboard!;
    kb.on('keydown-ENTER', () => {
      if (!this.overlay) this.go('bots');
    });
    kb.on('keydown-ESC', () => this.closeSettings());
    this.events.once('shutdown', () => {
      this.scale.off('resize', onResize);
      this.nameInput?.remove();
      this.nameInput = null;
      this.backdrop.destroy();
      this.root = null;
      this.overlay = null;
    });
  }

  private createNameInput(): HTMLInputElement {
    const el = document.createElement('input');
    el.type = 'text';
    el.maxLength = NAME_MAX;
    el.placeholder = 'Tên người chơi';
    el.value = hasSavedProfile() ? loadProfile().name : '';
    el.autocomplete = 'off';
    el.setAttribute('data-testid', 'player-name');
    Object.assign(el.style, {
      position: 'absolute', width: '260px', height: '36px', boxSizing: 'border-box', padding: '0 10px',
      font: `18px ${FONT}`, textAlign: 'center', color: '#e5e7eb', background: '#141a2b',
      border: '2px solid #3a4766', outline: 'none', zIndex: '20',
    } satisfies Partial<CSSStyleDeclaration>);
    el.addEventListener('focus', () => { el.style.borderColor = '#fde047'; });
    el.addEventListener('blur', () => {
      el.style.borderColor = '#3a4766';
      saveProfile({ name: sanitizeName(el.value) });
    });
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') el.blur();
      ev.stopPropagation();
    });
    document.body.appendChild(el);
    return el;
  }

  private build(): void {
    this.root?.destroy();
    this.overlay?.destroy();
    this.overlay = null;
    if (this.nameInput) this.nameInput.style.display = '';
    const w = this.scale.width;
    const h = this.scale.height;
    this.backdrop.resize(w, h);
    const root = this.add.container(0, 0);
    this.root = root;
    const cx = w / 2;
    const top = Math.max(40, h * 0.12);

    this.title = this.add
      .text(cx, top + 30, 'RIFT CLASH', { fontFamily: FONT, fontSize: `${Math.min(84, Math.floor(w / 9))}px`, fontStyle: 'bold', color: '#fde047', stroke: '#3b1d6e', strokeThickness: 10 })
      .setOrigin(0.5);
    const sub = label(this, cx, top + 100, 'Đấu trường 3 chọi 3 trong Vết Nứt giữa năm thế giới', 16, '#c4b5fd');
    root.add([this.title, sub]);

    const by = top + 175;
    if (this.nameInput) {
      const r = this.game.canvas.getBoundingClientRect();
      const sx = r.width / w || 1;
      const sy = r.height / h || 1;
      this.nameInput.style.left = `${r.left + (cx - 130) * sx}px`;
      this.nameInput.style.top = `${r.top + (by - 18) * sy}px`;
    }
    root.add(label(this, cx, by - 30, 'Tên của bạn', 13, PAL.dim));

    const bw = 280;
    const bh = 52;
    const bots = makeButton(this, cx, by + 62, bw, bh, 'Chơi với bot', () => this.go('bots'), { primary: true, size: 22 });
    const online = makeButton(this, cx, by + 62 + 66, bw, bh, 'Chơi online', () => this.go('online'), { size: 22 });
    const settings = makeButton(this, cx, by + 62 + 132, bw, bh, 'Cài đặt', () => this.openSettings(), { size: 22 });
    root.add([...bots.objs, ...online.objs, ...settings.objs]);
    root.add(label(this, cx, h - 44, 'Enter: chơi với bot  ·  M: tắt/bật tiếng  ·  Trong trận: Esc mở menu', 13, PAL.dim));
    const notice = this.registry.get('menuNotice') as string | undefined;
    if (notice) {
      root.add(label(this, cx, h - 70, notice, 15, PAL.danger));
      this.registry.remove('menuNotice');
    }
    this.tweens.killTweensOf(this.title);
    this.tweens.add({ targets: this.title, scale: { from: 1, to: 1.03 }, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private go(mode: PlayMode): void {
    if (this.nameInput) saveProfile({ name: sanitizeName(this.nameInput.value) });
    this.registry.set('playMode', mode);
    this.scene.start('HeroSelect');
  }

  private openSettings(): void {
    if (this.overlay) return;
    const w = this.scale.width;
    const h = this.scale.height;
    const cx = w / 2;
    const cy = h / 2;
    const pw = 400;
    const ph = 440;
    const c = this.add.container(0, 0).setDepth(20);
    const shade = this.add.rectangle(cx, cy, w, h, 0x000000, 0.6).setInteractive();
    const panel = makePanel(this, cx, cy, pw, ph);
    const block = makeSettingsBlock(this, cx, cy - ph / 2 + 70, pw - 60);
    const close = makeButton(this, cx, cy + ph / 2 - 40, 160, 40, 'Đóng', () => this.closeSettings(), { size: 18 });
    c.add([shade, panel, label(this, cx, cy - ph / 2 + 30, 'Cài đặt', 24, '#fde047'), ...block.objs, ...close.objs]);
    this.overlay = c;
    if (this.nameInput) this.nameInput.style.display = 'none';
  }

  private closeSettings(): void {
    if (!this.overlay) return;
    this.overlay.destroy();
    this.overlay = null;
    if (this.nameInput) this.nameInput.style.display = '';
  }

  override update(_t: number, dt: number): void {
    this.backdrop.update(dt);
  }
}
