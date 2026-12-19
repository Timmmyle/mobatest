import type { HeroDef } from '../types';
import { aldric } from './aldric';
import { elara } from './elara';
import { gorrum } from './gorrum';
import { kage } from './kage';
import { pyra } from './pyra';

export { aldric, elara, gorrum, kage, pyra };

/** All implemented heroes, keyed by id. */
export const HEROES: Readonly<Record<string, HeroDef>> = {
  [aldric.id]: aldric,
  [pyra.id]: pyra,
  [elara.id]: elara,
  [gorrum.id]: gorrum,
  [kage.id]: kage,
};

export function getHero(id: string): HeroDef | undefined {
  return HEROES[id];
}
