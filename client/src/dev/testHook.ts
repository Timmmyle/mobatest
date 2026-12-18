import type { GameNet } from '../net';
import { frame } from '../render/frameState';

/** Read-only plain-data hook for Playwright. Enabled in dev builds or with ?test=1. */
export function testHookEnabled(): boolean {
  return import.meta.env.DEV || new URLSearchParams(location.search).get('test') === '1';
}

export function installTestHook(net: GameNet): void {
  if (!testHookEnabled()) return;
  const heroes = () =>
    (frame.snap?.heroes ?? []).map((h) => ({ id: h.id, team: h.team, x: h.x, y: h.y, hp: h.hp, dead: h.dead }));
  const hook = Object.freeze({
    roomId: net.roomId,
    sessionId: net.sessionId,
    heroes,
    local: () => {
      const l = frame.snap?.local;
      return l
        ? { id: l.id, team: l.team, x: l.x, y: l.y, hp: l.hp, maxHp: l.maxHp, dead: l.dead, level: l.level, defId: l.defId, respawnAt: l.respawnAt }
        : null;
    },
    units: () =>
      (frame.snap?.units ?? []).map((u) => ({ id: u.id, kind: u.kind, team: u.team, x: u.x, y: u.y, hp: u.hp, dead: u.dead })),
  });
  Object.defineProperty(window, '__rift', { value: hook, writable: false, configurable: true, enumerable: true });
}
