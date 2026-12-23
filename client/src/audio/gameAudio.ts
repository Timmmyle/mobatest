import type { AnnounceEvent, CastFxEvent, DamageEvent, DeathEvent, GameOverEvent, ShopEvent } from '@rift/shared';
import type { GameNet, Snapshot } from '../net';
import { defOf } from '../render/heroInfo';
import { heroIdOf } from '../render/frameState';
import { channelPreview, newCasts, Recent, skillOfHero, skillRefById, walkTree } from '../render/skillLogic';
import { audio, spatialGain, type SfxName } from './index';
import { castSoundFor } from './castSound';
import { recallCompleted, recallProgress } from '../render/recallLogic';

/**
 * Maps net events and snapshot changes to sounds. Positional sounds fade with distance from the camera
 * and are dropped beyond ~1200 px. Purely presentational.
 */
export class GameAudio {
  private snap: Snapshot | null = null;
  private listener = { x: 0, y: 0 };
  private readonly lastAttack = new Map<string, number>();
  private lastRanks = -1;
  private wasRecalling = false;
  private recallPos = { x: 0, y: 0 };
  private offs: (() => void)[] = [];
  private pruneAt = 0;
  private readonly castSeen = new Recent();
  private readonly prevCd = new Map<string, number[]>();
  private readonly pendingCasts: { heroId: string; slot: number; at: number }[] = [];

  constructor(net: GameNet) {
    this.offs.push(
      net.on('damage', (ev) => this.onDamage(ev)),
      net.on('death', (ev) => this.onDeath(ev)),
      net.on('castFx', (ev) => this.onCast(ev)),
      net.on('castFailed', () => audio.play('castFail')),
      net.on('levelUp', (ev) => { if (ev.heroId === this.snap?.local?.id) audio.play('levelUp'); }),
      net.on('gold', (ev) => { if (ev.amount > 0 && ev.reason !== 'passive') audio.play('gold'); }),
      net.on('respawn', (ev) => { if (ev.unitId === this.snap?.local?.id) audio.play('respawn'); }),
      net.on('announce', (ev) => this.onAnnounce(ev)),
      net.on('shop', (ev) => this.onShop(ev)),
      net.on('gameOver', (ev) => this.onGameOver(ev, net)),
    );
  }

  destroy(): void {
    for (const o of this.offs) o();
    this.offs = [];
  }

  /** Per frame: listener position (camera center) and snapshot-derived sounds (basic attacks, skill learn). */
  sync(snap: Snapshot, listenerX: number, listenerY: number): void {
    this.snap = snap;
    this.listener.x = listenerX;
    this.listener.y = listenerY;
    for (const e of snap.heroes) this.checkAttack(e, snap, defOf(e)?.basicAttack.type === 'ranged');
    for (const e of snap.units) if (e.kind === 'minion' || e.kind === 'monster' || e.kind === 'summon') this.checkAttack(e, snap, e.defId === 'ranged');
    this.syncCooldownCasts(snap);
    const local = snap.local;
    if (local) {
      const sum = local.skillRanks.reduce((a, b) => a + b, 0);
      if (this.lastRanks >= 0 && sum > this.lastRanks) audio.play('skillLearn');
      this.lastRanks = sum;
      this.checkRecall(local);
    } else {
      this.wasRecalling = false;
    }
    if (snap.timeMs > this.pruneAt) {
      this.pruneAt = snap.timeMs + 10_000;
      const alive = new Set<string>([...snap.heroes.map((h) => h.id), ...snap.units.map((u) => u.id)]);
      for (const id of this.lastAttack.keys()) if (!alive.has(id)) this.lastAttack.delete(id);
    }
  }

  /**
   * Casts that send no castFx (self buffs, stealth, undying) are noticed from the cooldown that just started and get a
   * sound after a short grace period, unless a castFx of the same cast already played one.
   */
  private syncCooldownCasts(snap: Snapshot): void {
    const now = performance.now();
    for (const h of snap.heroes) {
      for (const slot of newCasts(this.prevCd.get(h.id), h.cooldownEnds, snap.timeMs)) this.pendingCasts.push({ heroId: h.id, slot, at: now + 170 });
      this.prevCd.set(h.id, h.cooldownEnds.slice());
    }
    for (let i = this.pendingCasts.length - 1; i >= 0; i--) {
      const p = this.pendingCasts[i]!;
      if (p.at > now) continue;
      this.pendingCasts.splice(i, 1);
      if (this.castSeen.hit(`${p.heroId}:${p.slot}`, now, 2500)) continue;
      const h = snap.heroes.find((x) => x.id === p.heroId);
      const skill = h ? skillOfHero(heroIdOf(h), p.slot) : undefined;
      if (!h || !skill) continue;
      let fx = '';
      walkTree(skill.actions, (n) => {
        if (!fx && typeof n.fx === 'string') fx = n.fx;
      });
      this.castSeen.mark(`${p.heroId}:${p.slot}`, now);
      this.at(castSoundFor({ fx, kind: 'self', skillId: skill.id }), h.x, h.y, h.id === snap.local?.id ? 1 : 0.8);
    }
  }

  private checkAttack(e: { id: string; x: number; y: number; attackingAt?: number; dead: boolean }, snap: Snapshot, ranged: boolean): void {
    const at = e.attackingAt ?? 0;
    const prev = this.lastAttack.get(e.id);
    this.lastAttack.set(e.id, at);
    // First sight of an entity only records its state (no burst when entering vision).
    if (prev === undefined || at <= prev || at <= 0 || e.dead) return;
    if (snap.timeMs - at > 400) return;
    this.at(ranged ? 'attackRanged' : 'attackMelee', e.x, e.y, 0.8, 0.95 + Math.random() * 0.1);
  }

  /** Own recall: sound when the channel starts, another one when it ends with a teleport (not when cancelled). */
  private checkRecall(local: { x: number; y: number; dead: boolean; recallStartAt?: number; recallEndsAt?: number }): void {
    const on = !local.dead && (local.recallEndsAt ?? 0) > 0 && recallProgress(local.recallStartAt, local.recallEndsAt, this.snap?.timeMs ?? 0) >= 0;
    if (on && !this.wasRecalling) audio.play('recallStart');
    else if (!on && this.wasRecalling && recallCompleted(true, false, Math.hypot(local.x - this.recallPos.x, local.y - this.recallPos.y))) audio.play('recallDone');
    if (on || !this.wasRecalling) this.recallPos = { x: local.x, y: local.y };
    this.wasRecalling = on;
  }

  private onShop(ev: ShopEvent): void {
    if (ev.heroId !== this.snap?.local?.id) return;
    if (ev.ok) audio.play(ev.action === 'buy' ? 'buy' : 'sell');
    else audio.play('castFail');
  }

  /** Plays a world-space sound with distance falloff. */
  private at(name: SfxName, x: number, y: number, vol = 1, pitch = 1): void {
    const g = spatialGain(Math.hypot(x - this.listener.x, y - this.listener.y));
    if (g > 0) audio.play(name, g * vol, pitch);
  }

  private posOf(id: string): { x: number; y: number } | null {
    const s = this.snap;
    if (!s) return null;
    return s.heroes.find((h) => h.id === id) ?? s.units.find((u) => u.id === id) ?? null;
  }

  private onDamage(ev: DamageEvent): void {
    const localId = this.snap?.local?.id;
    if (ev.targetId === localId) {
      audio.play('hurt');
      return;
    }
    if (ev.source === 'dot') return;
    if (ev.source === 'tower') this.at('towerShot', ev.x, ev.y);
    else this.at('hit', ev.x, ev.y, ev.sourceId === localId ? 1 : 0.7, 0.9 + Math.random() * 0.2);
  }

  private onDeath(ev: DeathEvent): void {
    const localId = this.snap?.local?.id;
    const pos = this.posOf(ev.unitId);
    switch (ev.unitKind) {
      case 'hero':
        if ((ev.multiKill ?? 0) >= 2 || ev.firstBlood) audio.play('multiKill', 0.9);
        if (ev.unitId === localId) audio.play('death');
        else if (ev.killerId === localId) audio.play('kill');
        else if (pos) this.at('heroDown', pos.x, pos.y, 0.8);
        break;
      case 'tower':
      case 'nexus':
        if (pos) this.at('towerDie', pos.x, pos.y);
        else audio.play('towerDie', 0.5);
        break;
      case 'monster':
      case 'boss':
      case 'herald':
        if (pos) this.at('monsterDie', pos.x, pos.y);
        break;
      case 'minion':
        if (pos) this.at('minionDie', pos.x, pos.y, 0.6);
        break;
      default:
        break;
    }
  }

  private onCast(ev: CastFxEvent): void {
    if (ev.slot === 0) return; // basic attacks are driven by the snapshot
    const now = performance.now();
    if (ev.kind !== 'zoneTrigger') {
      const key = `${ev.casterId}:${ev.slot}`;
      if (ev.kind === 'channel' && channelPreview(skillRefById(ev.skillId)?.skill).kind === 'beam') {
        this.castSeen.mark(key, now);
        this.at('castCharge', ev.from.x, ev.from.y, ev.casterId === this.snap?.local?.id ? 1 : 0.8);
        return;
      }
      this.castSeen.mark(key, now);
    }
    const name = castSoundFor(ev);
    // Machine-gun tracers fire many times a second: keep them quiet.
    const vol = (ev.casterId === this.snap?.local?.id ? 1 : 0.8) * (name === 'castGun' ? 0.5 : 1);
    this.at(name, ev.from.x, ev.from.y, vol);
  }

  private onAnnounce(ev: AnnounceEvent): void {
    if (ev.kind === 'bossSpawned' || ev.kind === 'bossKilled' || ev.kind === 'firstBlood') audio.play('alert', 0.8);
  }

  private onGameOver(ev: GameOverEvent, net: GameNet): void {
    const mine = this.snap?.local?.team ?? net.team;
    audio.play(ev.winner === mine ? 'victory' : 'defeat');
    audio.playMusic(null);
  }
}
