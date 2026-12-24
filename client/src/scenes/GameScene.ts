import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import type { EntityView, GameNet } from '../net';
import { drawMap, type MapView } from '../render/mapRenderer';
import { StructureLayer } from '../render/structureRenderer';
import { WorldFx } from '../render/worldFx';
import { travelTime } from '../render/rigPose';
import { EntityLayer, bodyBox } from '../render/entityRenderer';
import { ProjectileLayer } from '../render/projectileRenderer';
import { DamageNumbers } from '../render/floatText';
import { aimState, attackTargetOf, frame } from '../render/frameState';
import { visibleLock } from '../render/fxLogic';
import { display, snapScroll } from '../render/display';
import { FogLayer } from '../render/fogLayer';
import { LockWatch } from '../render/lockWatch';
import { HotKeys, HUD_EVENTS } from '../input/HotKeys';
import { InputController } from '../input/InputController';
import { SkillInput } from '../input/SkillInput';
import { uiState } from '../input/castSettings';
import { IndicatorLayer } from '../render/indicator';
import { SkillFxLayer } from '../render/skillFx';
import { SlashFx } from '../render/slashFx';
import { SkillCallouts } from '../render/skillCallout';
import { statusTracker } from '../render/statusTracker';
import { lastHitDamage } from '../render/heroInfo';
import { installTestHook } from '../dev/testHook';
import { audio } from '../audio';
import { GameAudio } from '../audio/gameAudio';

const EDGE_PX = 24;
const EDGE_SPEED = 900; // px/s
const FOLLOW_LERP = 0.15;
/** Camera jumps instead of gliding when the hero is this far from center (spawn, respawn, blink). */
const SNAP_DISTANCE = 600;
/** Camera looks slightly above the feet so the standing body is centered. */
const CAM_Y_OFFSET = -16;

export class GameScene extends Phaser.Scene {
  private net!: GameNet;
  private map!: MapDef;
  private view!: MapView;
  private layer!: EntityLayer;
  private structures!: StructureLayer;
  private worldFx!: WorldFx;
  private projectiles!: ProjectileLayer;
  private numbers!: DamageNumbers;
  private input2!: InputController;
  private skillInput!: SkillInput;
  private indicator!: IndicatorLayer;
  private skillFx!: SkillFxLayer;
  private slashFx!: SlashFx;
  private callouts!: SkillCallouts;
  private gameAudio!: GameAudio;
  private fog!: FogLayer;
  private hotKeys!: HotKeys;
  private readonly lockWatch = new LockWatch();
  /** False until the camera has snapped onto the local hero (first frame, re-lock). */
  private wasLocked = false;
  private latestEnemies: EntityView[] = [];

  constructor() {
    super('Game');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    this.map = this.registry.get('map') as MapDef;
    const worldW = this.map.cols * this.map.tileSize;
    const worldH = this.map.rows * this.map.tileSize;
    this.view = drawMap(this, this.map);
    this.structures = new StructureLayer(this, this.view);
    this.worldFx = new WorldFx(this);
    this.layer = new EntityLayer(this, this.view);
    this.projectiles = new ProjectileLayer(this);
    this.numbers = new DamageNumbers(this);
    // Pad the camera bounds by half a viewport on every side so the locked camera can
    // keep the hero centered even at the map edges (area outside the map shows background).
    const fitBounds = (): void => {
      const cam = this.cameras.main.setZoom(display.scale);
      const halfW = cam.width / cam.zoom / 2;
      const halfH = cam.height / cam.zoom / 2;
      cam.setBounds(-halfW, -halfH, worldW + halfW * 2, worldH + halfH * 2);
    };
    fitBounds();
    this.scale.on('resize', fitBounds);
    this.events.once('shutdown', () => this.scale.off('resize', fitBounds));
    this.cameras.main.setBackgroundColor('#111111');
    this.input2 = new InputController(
      this,
      this.net,
      (x, y) => this.pickEnemy(x, y),
      () => !(frame.snap?.local?.dead ?? false),
    );
    // Esc opens the pause menu, unless it is only cancelling a skill aim. Registered (capture) BEFORE SkillInput
    // so it still sees the aim state SkillInput is about to clear.
    const onEsc = (ev: KeyboardEvent): void => {
      if (ev.code !== 'Escape' || ev.repeat || this.skillInput.aiming !== null) return;
      // Esc closes the shop first, then opens the pause menu.
      this.game.events.emit(uiState.shopOpen ? HUD_EVENTS.closeShop : 'toggle-pause');
    };
    window.addEventListener('keydown', onEsc, true);
    this.skillInput = new SkillInput(this, this.net, this.input2, () => !(frame.snap?.local?.dead ?? false));
    this.input2.blockAttack = () => this.skillInput.aiming !== null || uiState.overUi || uiState.modal || uiState.shopOpen;
    this.hotKeys = new HotKeys(this, this.net, () => !(frame.snap?.local?.dead ?? false));
    this.fog = new FogLayer(this, this.map);
    const onMinimapGoto = (x: number, y: number): void => {
      // Locked camera follows the hero: the click only pings on the minimap. Unlocked (Space): jump the view.
      if (!this.input2.cameraLocked) this.cameras.main.centerOn(x, y);
    };
    this.game.events.on(HUD_EVENTS.minimapGoto, onMinimapGoto);
    this.indicator = new IndicatorLayer(this);
    statusTracker.attach(this.net);
    this.skillFx = new SkillFxLayer(this, this.net);
    this.slashFx = new SlashFx(this, this.net);
    this.callouts = new SkillCallouts(this, this.net);
    installTestHook(this.net, this.cameras.main);
    this.gameAudio = new GameAudio(this.net);
    audio.playMusic('battle');

    const offs = [
      this.net.on('damage', (ev) => {
        this.numbers.spawn(ev);
        this.layer.flash(ev.targetId);
      }),
      this.net.on('castFx', (ev) => { if (ev.slot !== 0) this.layer.onCast(ev.casterId, ev.slot, travelTime(ev), ev.kind === 'channel'); }),
      this.net.on('death', (ev) => {
        if (ev.unitKind === 'minion') this.layer.onMinionDeath(ev.unitId);
      }),
      this.net.on('gold', (ev) => this.worldFx.onGold(ev)),
      this.net.on('levelUp', (ev) => this.worldFx.onLevelUp(ev)),
    ];
    this.scene.launch('Hud');
    this.events.once('shutdown', () => {
      this.skillFx.destroy();
      this.slashFx.destroy();
      this.callouts.destroy();
      statusTracker.detach();
      this.gameAudio.destroy();
      this.hotKeys.destroy();
      this.fog.destroy();
      this.layer.destroy();
      this.game.events.off(HUD_EVENTS.minimapGoto, onMinimapGoto);
      window.removeEventListener('keydown', onEsc, true);
      audio.playMusic(null);
      uiState.overUi = false;
      uiState.modal = false;
      uiState.shopOpen = false;
      for (const off of offs) off();
      this.scene.stop('Hud');
    });
  }

  /** Enemy whose standing body (not just the feet ring) contains the world point; front-most wins. */
  private pickEnemy(wx: number, wy: number): EntityView | null {
    let best: EntityView | null = null;
    for (const e of this.latestEnemies) {
      const b = bodyBox(e);
      if (wx < b.x0 || wx > b.x1 || wy < b.y0 || wy > b.y1) continue;
      if (!best || e.y > best.y) best = e;
    }
    return best;
  }

  override update(_t: number, dtMs: number): void {
    const snap = this.net.snapshot();
    frame.snap = snap;
    const all: EntityView[] = [...snap.heroes, ...snap.units];
    const myTeam = snap.local?.team ?? this.net.team;
    this.latestEnemies = all.filter((e) => !e.dead && e.team !== myTeam && e.id !== snap.local?.id);
    const visibleIds = new Set(all.map((x) => x.id));
    // The locked target vanished (fog / bush / stealth): drop the lock instead of chasing a ghost.
    if (this.lockWatch.shouldDrop(attackTargetOf(snap.local), visibleIds, this.time.now)) this.net.stopAttack();
    aimState.slot = this.skillInput.aiming ?? 0;
    aimState.x = this.input2.aim.x;
    aimState.y = this.input2.aim.y;
    this.layer.sync(all, snap.timeMs, visibleLock(attackTargetOf(snap.local), visibleIds), { myTeam: myTeam ?? null, localId: snap.local?.id ?? '', lastHitDmg: lastHitDamage(snap.local) });
    this.structures.sync(snap.units, snap.timeMs, myTeam ?? null, snap.local);
    this.projectiles.sync(snap);
    this.worldFx.update(snap);
    this.fog.update(snap, myTeam === 'blue' || myTeam === 'red' ? myTeam : null);
    this.skillFx.sync(snap);
    this.slashFx.sync();
    this.callouts.sync(snap);
    {
      const c = this.cameras.main;
      this.gameAudio.sync(snap, c.scrollX + c.width / 2, c.scrollY + c.height / 2);
    }
    this.numbers.update();

    const cam = this.cameras.main;
    if (this.input2.cameraLocked) {
      const me = snap.local;
      if (me) {
        const cx = cam.scrollX + cam.width / 2;
        const cy = cam.scrollY + cam.height / 2;
        const ty = me.y + CAM_Y_OFFSET;
        const far = Math.hypot(me.x - cx, ty - cy) > SNAP_DISTANCE;
        if (!this.wasLocked || far) {
          cam.centerOn(me.x, ty);
        } else {
          // Frame-rate independent smoothing: same feel at 30 or 144 FPS.
          const k = 1 - Math.pow(1 - FOLLOW_LERP, dtMs / (1000 / 60));
          cam.centerOn(cx + (me.x - cx) * k, cy + (ty - cy) * k);
        }
      }
    } else {
      const p = this.input.activePointer;
      const inWindow = p.x >= 0 && p.y >= 0 && p.x <= cam.width && p.y <= cam.height;
      if (inWindow) {
        const step = (EDGE_SPEED * dtMs) / 1000;
        if (p.x < EDGE_PX) cam.scrollX -= step;
        else if (p.x > cam.width - EDGE_PX) cam.scrollX += step;
        if (p.y < EDGE_PX) cam.scrollY -= step;
        else if (p.y > cam.height - EDGE_PX) cam.scrollY += step;
      }
    }
    this.wasLocked = this.input2.cameraLocked && !!snap.local;
    cam.scrollX = snapScroll(cam.scrollX, cam.width, cam.zoom);
    cam.scrollY = snapScroll(cam.scrollY, cam.height, cam.zoom);
    this.input2.update();
    const hover = this.input2.hoverId ? (this.latestEnemies.find((e) => e.id === this.input2.hoverId) ?? null) : null;
    this.indicator.update(snap, this.skillInput.aiming, this.input2.aim, hover);
  }
}
