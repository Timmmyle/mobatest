import Phaser from 'phaser';
import { uiPoint } from '../render/display';
import { audio, audioSettings } from '../audio';
import { castSettings } from '../input/castSettings';

/** Shared look of menu widgets (flat pixel panels, 2 px borders). */
export const PAL = {
  bg: 0x0b0f1a,
  panel: 0x141a2b,
  panelHi: 0x1e2740,
  border: 0x3a4766,
  accent: 0xfde047,
  text: '#e5e7eb',
  dim: '#9ca3af',
  danger: '#fca5a5',
} as const;

export const FONT = 'monospace';

export function label(scene: Phaser.Scene, x: number, y: number, text: string, size = 16, color: string = PAL.text, origin: [number, number] = [0.5, 0.5]): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#000000', strokeThickness: Math.max(2, Math.round(size / 8)) })
    .setOrigin(origin[0], origin[1]);
}

export interface ButtonHandle {
  objs: Phaser.GameObjects.GameObject[];
  box: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
  setLabel(t: string): void;
  setEnabled(on: boolean): void;
  setPos(x: number, y: number): void;
}

/** Rectangular text button (center origin). Plays the UI click sound. */
export function makeButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  onClick: () => void,
  opts: { size?: number; primary?: boolean; onHover?: (over: boolean) => void } = {},
): ButtonHandle {
  const base = opts.primary ? 0x3b2f0b : PAL.panel;
  const hi = opts.primary ? 0x6b5410 : PAL.panelHi;
  const box = scene.add.rectangle(x, y, w, h, base).setStrokeStyle(2, opts.primary ? PAL.accent : PAL.border);
  const t = label(scene, x, y, text, opts.size ?? 18, opts.primary ? '#fde047' : PAL.text);
  let enabled = true;
  box.setInteractive({ useHandCursor: true });
  box.on('pointerover', () => {
    if (!enabled) return;
    box.setFillStyle(hi);
    audio.play('uiHover');
    opts.onHover?.(true);
  });
  box.on('pointerout', () => {
    box.setFillStyle(base);
    opts.onHover?.(false);
  });
  box.on('pointerdown', () => {
    if (!enabled) return;
    audio.play('uiClick');
    onClick();
  });
  return {
    objs: [box, t],
    box,
    text: t,
    setLabel: (s) => t.setText(s),
    setEnabled: (on) => {
      enabled = on;
      t.setAlpha(on ? 1 : 0.4);
      box.setAlpha(on ? 1 : 0.5);
    },
    setPos: (nx, ny) => {
      box.setPosition(nx, ny);
      t.setPosition(nx, ny);
    },
  };
}

/** Horizontal 0..1 slider with a caption and a percentage readout. */
export function makeSlider(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  caption: string,
  get: () => number,
  set: (v: number) => void,
): Phaser.GameObjects.GameObject[] {
  const left = x - w / 2;
  const cap = label(scene, left, y - 18, caption, 14, PAL.dim, [0, 0.5]);
  const pct = label(scene, left + w, y - 18, '', 14, PAL.text, [1, 0.5]);
  const track = scene.add.rectangle(x, y + 4, w, 8, 0x0b0f1a).setStrokeStyle(2, PAL.border);
  const fill = scene.add.rectangle(left, y + 4, 0, 8, PAL.accent).setOrigin(0, 0.5);
  const knob = scene.add.rectangle(left, y + 4, 12, 22, 0xe5e7eb).setStrokeStyle(2, 0x000000);
  const zone = scene.add.rectangle(x, y + 4, w + 20, 34, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
  const refresh = (): void => {
    const v = get();
    fill.width = w * v;
    knob.x = left + w * v;
    pct.setText(`${Math.round(v * 100)}%`);
  };
  let dragging = false;
  const apply = (p: Phaser.Input.Pointer): void => {
    set(Math.min(1, Math.max(0, (uiPoint(p).x - left) / w)));
    refresh();
  };
  zone.on('pointerdown', (p: Phaser.Input.Pointer) => {
    dragging = true;
    apply(p);
  });
  const move = (p: Phaser.Input.Pointer): void => { if (dragging) apply(p); };
  const up = (): void => {
    if (dragging) audio.play('hit', 0.6);
    dragging = false;
  };
  scene.input.on('pointermove', move);
  scene.input.on('pointerup', up);
  zone.once('destroy', () => {
    scene.input.off('pointermove', move);
    scene.input.off('pointerup', up);
  });
  refresh();
  return [cap, pct, track, fill, knob, zone];
}

/**
 * Settings block: master / effects / music volume, mute, cast mode. Returns the objects and its height
 * so the caller can add them to a container and place buttons below.
 */
export function makeSettingsBlock(scene: Phaser.Scene, cx: number, top: number, w: number): { objs: Phaser.GameObjects.GameObject[]; height: number } {
  const objs: Phaser.GameObjects.GameObject[] = [];
  const s = audioSettings;
  objs.push(...makeSlider(scene, cx, top + 20, w, 'Âm lượng tổng', () => s.data.master, (v) => s.set('master', v)));
  objs.push(...makeSlider(scene, cx, top + 80, w, 'Hiệu ứng', () => s.data.sfx, (v) => s.set('sfx', v)));
  objs.push(...makeSlider(scene, cx, top + 140, w, 'Nhạc nền', () => s.data.music, (v) => s.set('music', v)));
  const mute = makeButton(scene, cx, top + 200, w, 34, '', () => { s.toggleMute(); refresh(); }, { size: 15 });
  const cast = makeButton(scene, cx, top + 244, w, 34, '', () => { castSettings.toggle(); refresh(); }, { size: 15 });
  const refresh = (): void => {
    mute.setLabel(s.data.muted ? 'Tiếng: TẮT  (phím M)' : 'Tiếng: BẬT  (phím M)');
    cast.setLabel(castSettings.mode === 'quick' ? 'Tung chiêu: nhanh (F1 đổi)' : 'Tung chiêu: giữ để ngắm (F1 đổi)');
  };
  refresh();
  const off = s.onChange(refresh);
  mute.box.once('destroy', off);
  objs.push(...mute.objs, ...cast.objs);
  return { objs, height: 270 };
}

/** Fullscreen dim + centered panel rectangle; returns the objects. */
export function makePanel(scene: Phaser.Scene, cx: number, cy: number, w: number, h: number): Phaser.GameObjects.Rectangle {
  return scene.add.rectangle(cx, cy, w, h, PAL.panel).setStrokeStyle(3, PAL.border);
}
