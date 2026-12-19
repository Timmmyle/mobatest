import { describe, expect, it } from 'vitest';
import { RIFT_MAP, VISION_RADIUS } from '@rift/shared';
import type { EntityView, HeroView, Snapshot } from '../net';
import { inVision, visionSources } from './fogLogic';

const unit = (over: Partial<EntityView>): EntityView => ({ id: 'u', kind: 'minion', defId: 'melee', team: 'blue', x: 100, y: 100, facing: 0, hp: 1, maxHp: 1, shield: 0, dead: false, statuses: [], ...over });
const hero = (over: Partial<HeroView>): HeroView => ({ ...unit({ kind: 'hero' }), kind: 'hero', sessionId: '', name: '', level: 1, xp: 0, gold: 0, skillPoints: 0, skillRanks: [], cooldownEnds: [], items: [], kills: 0, deaths: 0, assists: 0, respawnAt: 0, connected: true, isLocal: false, ...over } as HeroView);
const snap = (heroes: HeroView[], units: EntityView[]): Snapshot => ({ timeMs: 0, phase: 'playing', winner: '', local: null, heroes, units, zones: [] });

describe('visionSources', () => {
  it('counts only living allied things plus the fountain', () => {
    const s = visionSources(
      snap(
        [hero({ id: 'a', team: 'blue' }), hero({ id: 'b', team: 'red' }), hero({ id: 'c', team: 'blue', dead: true })],
        [unit({ id: 'm1' }), unit({ id: 'm2', team: 'red' }), unit({ id: 't', kind: 'tower', team: 'blue' }), unit({ id: 't2', kind: 'tower', team: 'blue', dead: true }), unit({ id: 'mon', kind: 'monster', team: 'neutral' })],
      ),
      'blue',
      RIFT_MAP,
    );
    expect(s.map((v) => v.r).sort()).toEqual([VISION_RADIUS.minion, VISION_RADIUS.tower, VISION_RADIUS.hero, VISION_RADIUS.tower].sort());
  });
  it('inVision tests circle membership with margin', () => {
    const src = [{ x: 0, y: 0, r: 100 }];
    expect(inVision(src, 90, 0)).toBe(true);
    expect(inVision(src, 110, 0)).toBe(false);
    expect(inVision(src, 110, 0, 20)).toBe(true);
  });
});
