import Phaser from 'phaser';
import { ENV_FILES, ENV_SCALE } from './envFiles';

const rawKey = (file: string): string => `env-${file}`;

/** Queue the environment pictures (call in a scene's preload). */
export function preloadEnv(scene: Phaser.Scene): void {
  for (const [group, files] of Object.entries(ENV_FILES)) {
    for (const f of files) if (!scene.textures.exists(rawKey(f))) scene.load.image(rawKey(f), `env/${group}/${f}.png`);
  }
}

/** Original picture (1:1 art pixels), or null when it did not load. */
export function envImage(scene: Phaser.Scene, file: string): HTMLImageElement | null {
  return scene.textures.exists(rawKey(file)) ? (scene.textures.get(rawKey(file)).getSourceImage() as HTMLImageElement) : null;
}

/** Enlarged with hard edges, then scaled smoothly: even pixels at any display scale (same as the hero art). */
const BAKE = 3;
export const envScale = ENV_SCALE / BAKE;

/** Texture key of a picture ready to show with `envScale`, or null when it did not load. */
export function envTexture(scene: Phaser.Scene, file: string): string | null {
  const key = `${rawKey(file)}-big`;
  if (scene.textures.exists(key)) return key;
  const src = envImage(scene, file);
  const tex = src && scene.textures.createCanvas(key, src.width * BAKE, src.height * BAKE);
  if (!src || !tex) return null;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, src.width * BAKE, src.height * BAKE);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return key;
}
