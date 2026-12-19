import type Phaser from 'phaser';
import type { GameNet } from '../net';
import { frame } from '../render/frameState';

/** Read-only plain-data hook for Playwright. Enabled in dev builds or with ?test=1. */
export function testHookEnabled(): boolean {
  return import.meta.env.DEV || new URLSearchParams(location.search).get('test') === '1';
}

export function installTestHook(net: GameNet, camera: Phaser.Cameras.Scene2D.Camera): void {
  if (!testHookEnabled()) return;
  const heroes = () =>
    (frame.snap?.heroes ?? []).map((h) => ({ id: h.id, team: h.team, x: h.x, y: h.y, hp: h.hp, dead: h.dead }));
  /** CSS pixel offset of the game canvas inside the page (canvas may not start at 0,0). */
  const canvasOffset = () => {
    const r = camera.scene.game.canvas.getBoundingClientRect();
    return { left: r.left, top: r.top, sx: r.width / camera.scene.scale.width || 1, sy: r.height / camera.scene.scale.height || 1 };
  };
  const hook = Object.freeze({
    roomId: net.roomId,
    sessionId: net.sessionId,
    heroes,
    local: () => {
      const l = frame.snap?.local;
      return l
        ? {
            id: l.id, team: l.team, x: l.x, y: l.y, hp: l.hp, maxHp: l.maxHp, dead: l.dead, level: l.level, defId: l.defId,
            respawnAt: l.respawnAt, shield: l.shield, skillPoints: l.skillPoints, skillRanks: [...l.skillRanks],
            cooldownEnds: [...l.cooldownEnds], xp: l.xp, gold: l.gold, buffs: (l.buffs ?? []).map((b) => ({ id: b.id, endsAt: b.endsAt })), statuses: l.statuses.map((s) => ({ type: s.type, endsAt: s.endsAt })),
          }
        : null;
    },
    /** Scoreboard data of every hero (hidden enemies included). */
    roster: () =>
      (frame.snap?.roster ?? []).map((r) => ({
        id: r.id, name: r.name, team: r.team, heroId: r.heroId, level: r.level, kills: r.kills, deaths: r.deaths, assists: r.assists, cs: r.cs,
        items: [...r.items], dead: r.dead, isBot: r.isBot, connected: r.connected, isLocal: r.isLocal, visible: r.visible,
      })),
    /** Own item slots ('' = empty) and gold. */
    items: () => ({ items: [...(frame.snap?.local?.items ?? [])], gold: frame.snap?.local?.gold ?? 0 }),
    recall: () => {
      const l = frame.snap?.local;
      return l ? { startAt: l.recallStartAt ?? 0, endsAt: l.recallEndsAt ?? 0 } : null;
    },
    connection: () => net.connection ?? 'connected',
    units: () =>
      (frame.snap?.units ?? []).map((u) => ({ id: u.id, kind: u.kind, team: u.team, x: u.x, y: u.y, hp: u.hp, dead: u.dead })),
    minions: () =>
      (frame.snap?.units ?? [])
        .filter((u) => u.kind === 'minion')
        .map((u) => ({ id: u.id, defId: u.defId, team: u.team, x: u.x, y: u.y, hp: u.hp, maxHp: u.maxHp, dead: u.dead, targetId: u.targetId ?? '' })),
    /** Towers and nexus incl. destroyed ones. */
    structures: () =>
      (frame.snap?.units ?? [])
        .filter((u) => u.kind === 'tower' || u.kind === 'nexus')
        .map((u) => ({ id: u.id, kind: u.kind, defId: u.defId, team: u.team, x: u.x, y: u.y, hp: u.hp, maxHp: u.maxHp, dead: u.dead, invulnerable: u.invulnerable === true, targetId: u.targetId ?? '' })),
    monsters: () =>
      (frame.snap?.units ?? [])
        .filter((u) => u.kind === 'monster' || u.kind === 'boss')
        .map((u) => ({ id: u.id, kind: u.kind, defId: u.defId, x: u.x, y: u.y, hp: u.hp, maxHp: u.maxHp, dead: u.dead, invulnerable: u.invulnerable === true })),
    phase: () => ({ phase: frame.snap?.phase ?? '', winner: frame.snap?.winner ?? '' }),
    zones: () => (frame.snap?.zones ?? []).map((z) => ({ id: z.id, skillId: z.skillId, shape: z.shape, x: z.x, y: z.y, endsAt: z.endsAt })),
    timeMs: () => frame.snap?.timeMs ?? 0,
    /** World px -> CSS pixel position in the page, from the real camera (scroll, zoom, canvas offset). */
    worldToScreen: (x: number, y: number) => {
      const o = canvasOffset();
      return {
        x: o.left + (x - camera.worldView.x) * camera.zoom * o.sx,
        y: o.top + (y - camera.worldView.y) * camera.zoom * o.sy,
      };
    },
    camera: () => ({ scrollX: camera.scrollX, scrollY: camera.scrollY, zoom: camera.zoom }),
  });
  Object.defineProperty(window, '__rift', { value: hook, writable: false, configurable: true, enumerable: true });
}
