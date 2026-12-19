import { JUNGLE_CAMPS } from '@rift/shared';

export type MonsterClass = 'normal' | 'red' | 'blue' | 'boss';

export interface MonsterLook {
  cls: MonsterClass;
  name: string;
  /** Body fill and accent stripe (placeholder colors). */
  fill: number;
  accent: number;
  letter: string;
}

const LOOKS: Record<MonsterClass, Pick<MonsterLook, 'fill' | 'accent'>> = {
  normal: { fill: 0x8a7f6a, accent: 0x57534e },
  red: { fill: 0xc2410c, accent: 0xfacc15 },
  blue: { fill: 0x0284c7, accent: 0x67e8f9 },
  boss: { fill: 0x6d28d9, accent: 0xf0abfc },
};

const byId = new Map<string, { name: string; cls: MonsterClass }>();
for (const camp of Object.values(JUNGLE_CAMPS)) {
  const cls: MonsterClass = camp.kind === 'redBuff' ? 'red' : camp.kind === 'blueBuff' ? 'blue' : camp.kind === 'boss' ? 'boss' : 'normal';
  for (const m of camp.monsters) byId.set(m.id, { name: m.name, cls });
}

/** Look of a jungle monster from its MonsterDef id; unknown ids fall back to a normal grey monster. */
export function monsterLook(defId: string, kind: string): MonsterLook {
  const info = byId.get(defId);
  const cls: MonsterClass = info?.cls ?? (kind === 'boss' ? 'boss' : 'normal');
  const name = info?.name ?? defId;
  const letters: Record<MonsterClass, string> = { normal: 'Q', red: 'Đ', blue: 'X', boss: 'B' };
  return { cls, name, ...LOOKS[cls], letter: letters[cls] };
}
