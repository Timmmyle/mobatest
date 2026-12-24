import Phaser from 'phaser';
import {
  CLIP_MS, DRAW_ORDER, LAND_MS, RIGS, flipFor, hasStance, partFiles, poseOf, spinAt, stageAt, swingAt, viewFor,
  type PartName, type RigClip, type RigDef, type RigView,
} from './rigPose';

/** Extra pictures some heroes have (projectiles). */
const EXTRA_FILES: Readonly<Record<string, readonly string[]>> = {
  gorrum: ['rock'], pyra: ['flame1', 'flame2'], ragna: ['javelin'],
  nguyetco: ['ice_shard'], rex: ['bullet', 'sonic'], atlas7: ['hook'], morghul: ['skeleton', 'soul'], lumen: ['light_bolt'],
};

/** Art is enlarged this much with hard edges, then scaled smoothly: even pixels at any display scale. */
const BAKE = 3;

const rawKey = (heroId: string, file: string): string => `art-${heroId}-${file}`;

/** Queue the hero pictures (call in a scene's preload). A missing file only means the placeholder is used. */
export function preloadRigs(scene: Phaser.Scene): void {
  for (const [id, rig] of Object.entries(RIGS)) {
    for (const file of [...partFiles(rig), ...(EXTRA_FILES[id] ?? [])]) {
      const key = rawKey(id, file);
      if (!scene.textures.exists(key)) scene.load.image(key, `heroes/${id}/parts/${file}.png`);
    }
  }
}

/** Texture key of an enlarged hero picture, or null when the file is not loaded. */
export function artTexture(scene: Phaser.Scene, heroId: string, file: string): string | null {
  const raw = rawKey(heroId, file);
  const key = `${raw}-big`;
  if (scene.textures.exists(key)) return key;
  if (!scene.textures.exists(raw)) return null;
  const src = scene.textures.get(raw).getSourceImage() as HTMLImageElement;
  const tex = scene.textures.createCanvas(key, src.width * BAKE, src.height * BAKE);
  if (!tex) return null;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, src.width * BAKE, src.height * BAKE);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return key;
}

/** Scale to give an image made with `artTexture` so that one art pixel is `scale` world px. */
export const artScale = (scale: number): number => scale / BAKE;

export function rigFor(scene: Phaser.Scene, heroId: string): RigDef | null {
  const rig = RIGS[heroId];
  if (!rig) return null;
  return partFiles(rig).every((f) => scene.textures.exists(rawKey(heroId, f))) ? rig : null;
}

export interface RigState {
  x: number;
  y: number;
  facing: number;
  dead: boolean;
  timeMs: number;
  /** Scene clock, for clips. */
  now: number;
  attackingAt: number;
  windupMs: number;
  casting: boolean;
  channelling: boolean;
  /** Skill being aimed (own hero) or cast, 0 = none. */
  slot: number;
  /** Angle to the cursor while aiming: the figure looks there. */
  aim: number | null;
}

/** A hero drawn from separate pictures. `root` has its origin at the feet. */
export class HeroRig {
  readonly root: Phaser.GameObjects.Container;
  /** Lean towards the target, 0..1 (used for the lunge). */
  strike = 0;
  private readonly parts: Partial<Record<PartName, Phaser.GameObjects.Image>>;
  private readonly names: PartName[];
  private view: RigView | null = null;
  private flip = false;
  private walk = 0;
  private walkAmount = 0;
  private raise = 0;
  private ready: RigClip | null = null;
  private bowDrawn = false;
  private lastX = NaN;
  private lastY = NaN;
  private lastNow = NaN;
  private attackSeen = -1e9;
  private swingArm: 0 | 1 = 1;
  private clip: RigClip | null = null;
  private clipAt = 0;
  private clipMs = 1;
  private clipHit = 0.35;
  /** Last spell with a lifted staff. */
  private liftSlot = 0;
  private liftAt = -1e9;
  /** Channelled skill: its stance is kept while the channel lasts. */
  private holdSlot = 0;
  private channelling = false;

  constructor(private readonly scene: Phaser.Scene, private readonly heroId: string, private readonly rig: RigDef) {
    const img = (file: string, ox: number, oy: number): Phaser.GameObjects.Image =>
      scene.add.image(0, 0, artTexture(scene, heroId, file) ?? '').setOrigin(ox, oy);
    const size = scene.textures.get(rawKey(heroId, 'body_front')).getSourceImage();
    const ox = rig.feetX / size.width;
    const oy = rig.feetY / size.height;
    this.parts = {
      body: img('body_front', ox, oy),
      head: img('head_front', ox, oy),
      armL: img('arm', 0.5, 0),
      armR: img('arm', 0.5, 0),
      footL: img('foot', 0.5, 1),
      footR: img('foot', 0.5, 1),
      ...(rig.weapon ? { weapon: img('weapon', 0.5, 0.5) } : {}),
      ...(rig.shield ? { shield: img('shield', 0.5, 0.5) } : {}),
      ...(rig.ammo ? { ammo: img(rig.ammo, 0.5, 0.5) } : {}),
    };
    this.names = Object.keys(this.parts) as PartName[];
    this.root = scene.add.container(0, 0, this.names.map((p) => this.parts[p]!));
  }

  /**
   * A skill went off. castFx can fire several times per cast: a running clip is not restarted.
   * `travelMs`: flight time of a dash or leap, the blow then lands on arrival.
   * `channel`: a channelled skill starts, only its stance is shown until the shots come.
   */
  cast(slot: 1 | 2 | 3, now: number, travelMs = 0, channel = false): void {
    if (channel) {
      this.holdSlot = slot;
      return;
    }
    let clip = this.rig.clips[slot - 1]!;
    // The hero runs after the thrown spear.
    if (clip === 'hurl' && travelMs > 0) clip = 'fetch';
    if (this.clip === clip && now - this.clipAt < this.clipMs) return;
    // A delayed spell reports again when it goes off: the staff was already lifted for it.
    if (clip === 'lift' && slot === this.liftSlot && now - this.liftAt < 1500) return;
    if (clip === 'lift') {
      this.liftSlot = slot;
      this.liftAt = now;
    }
    this.clip = clip;
    this.clipAt = now;
    const land = LAND_MS[clip];
    const travels = travelMs > 0 && land !== undefined;
    this.clipMs = travels ? travelMs + land : CLIP_MS[clip];
    this.clipHit = travels ? travelMs / this.clipMs : 0.35;
    if (!this.channelling) this.raise = 0;
  }

  update(s: RigState): void {
    const dt = Number.isNaN(this.lastNow) ? 0 : Math.min(100, s.now - this.lastNow);
    const moved = Number.isNaN(this.lastX) ? 0 : Math.hypot(s.x - this.lastX, s.y - this.lastY);
    this.lastX = s.x;
    this.lastY = s.y;
    this.lastNow = s.now;
    // The stride follows the distance walked, so speed boosts show; jumps and teleports are not steps.
    const walking = !s.dead && moved > 0.2 && moved < 40;
    if (walking) this.walk = (this.walk + moved * (1.66 / this.rig.height)) % (Math.PI * 2);
    this.walkAmount += ((walking ? 1 : 0) - this.walkAmount) * Math.min(1, dt / 70);
    this.channelling = s.channelling;
    const slot = s.slot || (s.channelling ? this.holdSlot : 0);
    const wanted = s.dead ? null : (this.rig.clips[slot - 1] ?? null);
    const stance = !s.dead && (wanted ? hasStance(wanted) : s.casting || s.channelling);
    if (stance) this.ready = wanted;
    this.raise += ((stance ? 1 : 0) - this.raise) * Math.min(1, dt / 45);
    if (this.raise < 0.01) this.raise = 0;

    if (!s.dead) {
      const facing = (stance && s.aim !== null ? s.aim : s.facing) + spinAt(this.clip, (s.now - this.clipAt) / this.clipMs);
      this.flip = flipFor(facing, this.flip);
      this.setView(viewFor(facing, this.view));
    }
    const view = this.view ?? 'front';
    if (s.attackingAt > this.attackSeen) {
      this.attackSeen = s.attackingAt;
      // Alternate fists; in the side view the near arm always strikes.
      this.swingArm = this.swingArm === 0 ? 1 : 0;
    }
    const swing = s.dead ? 0 : swingAt(s.timeMs - s.attackingAt, s.windupMs);
    this.strike = Math.max(0, swing);
    if (this.clip && (s.dead || s.now - this.clipAt >= this.clipMs)) this.clip = null;

    const pose = poseOf(this.rig, {
      view, walk: this.walk, walkAmount: this.walkAmount, timeMs: s.now, swing, swingArm: view === 'side' ? 1 : this.swingArm,
      stage: s.dead ? 0 : stageAt(s.timeMs - s.attackingAt, s.windupMs),
      raise: this.raise, ready: this.ready, clip: this.clip, clipT: this.clip ? (s.now - this.clipAt) / this.clipMs : 0, clipHit: this.clipHit,
    });
    if (this.rig.weapon?.style === 'bow') this.setBow(pose.ammo.sx > 0);
    const k = artScale(this.rig.scale);
    for (const name of this.names) {
      const p = pose[name];
      this.parts[name]!.setPosition(p.x * this.rig.scale, p.y * this.rig.scale).setRotation(p.rot).setScale(p.sx * k, p.sy * k);
    }
    this.root.setScale(view !== 'front' && view !== 'back' && this.flip ? -1 : 1, 1);
  }

  /** `ms` since the last hit taken: solid red, then a red tint. */
  setHit(ms: number): void {
    for (const name of this.names) {
      const img = this.parts[name]!;
      if (ms < 70) img.setTintFill(0xff4040);
      else if (ms < 160) img.setTint(0xff8080);
      else img.clearTint();
    }
  }

  private setBow(drawn: boolean): void {
    if (drawn === this.bowDrawn) return;
    this.bowDrawn = drawn;
    const key = artTexture(this.scene, this.heroId, drawn ? 'weapon_drawn' : 'weapon');
    if (key) this.parts.weapon!.setTexture(key);
  }

  private setView(view: RigView): void {
    if (view === this.view) return;
    this.view = view;
    for (const part of ['body', 'head'] as const) {
      const key = artTexture(this.scene, this.heroId, `${part}_${this.rig.art[view][part]}`);
      if (key) this.parts[part]!.setTexture(key);
    }
    this.parts.footR!.setFlipX(view === 'front' || view === 'back');
    this.root.removeAll(false);
    this.root.add(DRAW_ORDER[view].flatMap((p) => this.parts[p] ?? []));
  }
}
