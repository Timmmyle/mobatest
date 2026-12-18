import { RIFT_MAP, type MapDef } from '@rift/shared';
import { TEST_MAP } from './fixtures/testMap';

/** Map used when a room is created without (or with an unknown) mapId. */
export const DEFAULT_MAP: MapDef = RIFT_MAP;

const MAPS: Readonly<Record<string, MapDef>> = {
  [RIFT_MAP.id]: RIFT_MAP,
  [TEST_MAP.id]: TEST_MAP,
};

export function resolveMap(id?: unknown): MapDef {
  return (typeof id === 'string' && MAPS[id]) || DEFAULT_MAP;
}
