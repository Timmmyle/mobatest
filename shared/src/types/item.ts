import type { PassiveDef } from './skills';
import type { Stats } from './stats';

/** Shop item. Max ITEM_SLOTS per hero, bought within SHOP_RADIUS of own nexus. */
export interface ItemDef {
  id: string;
  name: string;
  description: string;
  cost: number;
  /** Flat stats added (cdr/lifesteal as fractions). */
  stats: Partial<Stats>;
  passive?: PassiveDef;
  /** Icon hint for the client (placeholder color/letter until art exists). */
  icon?: string;
}
