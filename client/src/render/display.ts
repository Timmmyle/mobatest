import Phaser from 'phaser';

/**
 * Screen scaling. The canvas always has as many pixels as the screen really shows (CSS size × devicePixelRatio),
 * so the browser never stretches it: with Windows scaling at 125 % / 150 % a stretched canvas breaks up the text.
 * Everything is laid out in "UI units" (1 unit = `display.scale` canvas pixels) and texts are rasterised at that scale.
 */

/** Window height (CSS px) the HUD is designed for; taller windows (1440p, ultrawide) scale everything up. */
const DESIGN_HEIGHT = 950;
/** Scale moves in quarter steps: 48 px tiles then stay on whole pixels. */
const STEP = 0.25;

/** Canvas pixels per UI unit, for a window `cssHeight` tall at device pixel ratio `dpr`. */
export function scaleFor(cssHeight: number, dpr: number): number {
  const k = dpr * Math.max(1, cssHeight / DESIGN_HEIGHT);
  return Math.max(1, Math.round(k / STEP) * STEP);
}

/** Canvas size in real pixels (even, so that the screen centre is a whole pixel). */
export function canvasSize(cssWidth: number, cssHeight: number, dpr: number): { width: number; height: number } {
  const even = (v: number): number => Math.max(2, Math.ceil((v * dpr - 0.01) / 2) * 2);
  return { width: even(cssWidth), height: even(cssHeight) };
}

export const display = { scale: 1 };

const ratio = (): number => window.devicePixelRatio || 1;

/** Phaser scale config for the current window; also sets `display.scale`. */
export function scaleConfig(): Phaser.Types.Core.ScaleConfig {
  display.scale = scaleFor(window.innerHeight, ratio());
  return { mode: Phaser.Scale.NONE, ...canvasSize(window.innerWidth, window.innerHeight, ratio()), zoom: 1 / ratio(), autoRound: false };
}

/** Visible size of a scene in UI units. */
export function viewSize(scene: Phaser.Scene): { width: number; height: number } {
  return { width: scene.scale.width / display.scale, height: scene.scale.height / display.scale };
}

/** Pointer position in UI units (scenes set up with `useUiCamera`). */
export function uiPoint(p: { x: number; y: number }): { x: number; y: number } {
  return { x: p.x / display.scale, y: p.y / display.scale };
}

/** CSS px per UI unit, to place and scale DOM inputs over the canvas. */
export function cssPerUnit(): number {
  return display.scale / ratio();
}

/** Menu / HUD scenes: the camera maps UI units to canvas pixels, from the top left corner. Call first in create(). */
export function useUiCamera(scene: Phaser.Scene): void {
  const apply = (): void => { scene.cameras.main.setOrigin(0, 0).setZoom(display.scale); };
  apply();
  scene.scale.on('resize', apply);
  scene.events.once('shutdown', () => scene.scale.off('resize', apply));
}

/** Camera scroll that puts the world on whole canvas pixels (zoom is around the viewport centre). */
export function snapScroll(scroll: number, viewport: number, zoom: number): number {
  const off = (viewport / 2) * (zoom - 1);
  return (Math.round(scroll * zoom + off) - off) / zoom;
}

type TextProto = { updateText(this: Phaser.GameObjects.Text): Phaser.GameObjects.Text };
type TextFactory = (this: unknown, x: number, y: number, text: string | string[], style?: Phaser.Types.GameObjects.Text.TextStyle) => Phaser.GameObjects.Text;

/** Texts are drawn at the display scale. Call once, before the game starts. */
export function installCrispText(): void {
  const factory = Phaser.GameObjects.GameObjectFactory.prototype as unknown as { text: TextFactory };
  const add = factory.text;
  factory.text = function (x, y, text, style) {
    return add.call(this, x, y, text, { resolution: display.scale, ...style });
  };
  // Phaser resets the filter on each upload. At a fractional scale a glyph can sit between two pixels:
  // nearest sampling (pixelArt) would then drop or double columns of it.
  const proto = Phaser.GameObjects.Text.prototype as unknown as TextProto;
  const update = proto.updateText;
  proto.updateText = function () {
    const out = update.call(this);
    if (!Number.isInteger(display.scale)) this.frame?.source?.setFilter(Phaser.Textures.FilterMode.LINEAR);
    return out;
  };
}

function rescaleTexts(list: readonly Phaser.GameObjects.GameObject[]): void {
  for (const o of list) {
    if (o instanceof Phaser.GameObjects.Text) o.setResolution(display.scale);
    else if (o instanceof Phaser.GameObjects.Container) rescaleTexts(o.list);
  }
}

/** Keeps the canvas at the real pixel size of the window (resize, browser zoom, move to another monitor). */
export function watchWindow(game: Phaser.Game): void {
  let last = `${window.innerWidth}x${window.innerHeight}@${ratio()}`;
  const apply = (): void => {
    const key = `${window.innerWidth}x${window.innerHeight}@${ratio()}`;
    if (key === last || !game.isBooted) return;
    last = key;
    const { width, height } = canvasSize(window.innerWidth, window.innerHeight, ratio());
    const before = display.scale;
    display.scale = scaleFor(window.innerHeight, ratio());
    // Same as setZoom + resize, with a single 'resize' event.
    const s = game.scale as Phaser.Scale.ScaleManager & { _resetZoom: boolean };
    s.zoom = 1 / ratio();
    s._resetZoom = true;
    s.resize(width, height);
    if (before !== display.scale) for (const scene of game.scene.getScenes(true)) rescaleTexts(scene.children.list);
  };
  window.addEventListener('resize', apply);
  const watchRatio = (): void => {
    window.matchMedia(`(resolution: ${ratio()}dppx)`).addEventListener('change', () => { apply(); watchRatio(); }, { once: true });
  };
  watchRatio();
}
