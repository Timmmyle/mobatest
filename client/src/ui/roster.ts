import { CLASS_BASE_STATS, type HeroClass, type HeroDef, type WorldId } from '@rift/shared';

/**
 * The 15-hero roster shown on the hero-select screen (GAME_DESIGN section 6).
 * CLIENT-SIDE COPY for the "coming soon" entries: names/titles/worlds of heroes that have no HeroDef yet.
 * TODO: when content lands in shared/ (HEROES), this list should move there (a `ROSTER` export) and this file shrinks
 * to the helpers below. A hero is selectable only if it exists in the HEROES map passed in.
 */
export interface RosterEntry {
  id: string;
  name: string;
  title: string;
  world: WorldId;
  heroClass: HeroClass;
}

export const CLASS_ORDER: readonly HeroClass[] = ['tank', 'fighter', 'assassin', 'mage', 'marksman'];

export const CLASS_LABEL: Readonly<Record<HeroClass, string>> = {
  tank: 'Đỡ đòn',
  fighter: 'Đấu sĩ',
  assassin: 'Sát thủ',
  mage: 'Pháp sư',
  marksman: 'Xạ thủ',
};

/** GAME_DESIGN section 4 "Đặc tính hệ", display text only (the engine implements the real numbers). */
export const CLASS_TRAIT_TEXT: Readonly<Record<HeroClass, string>> = {
  tank: 'Giảm 15% thời gian bị khống chế.',
  fighter: 'Đánh thường hồi 3% máu đã mất.',
  assassin: 'Ngoài giao tranh 3 giây: +20% tốc chạy.',
  mage: 'Chiêu trúng tướng địch: giảm 0,5 giây hồi các chiêu còn lại.',
  marksman: '+4% tốc đánh mỗi cấp.',
};

export const WORLD_LABEL: Readonly<Record<WorldId, string>> = {
  light: 'Thánh Quang',
  east: 'Đông Phương',
  machine: 'Cơ Giới',
  wild: 'Hoang Dã',
  abyss: 'Vực Thẳm',
};

export const ROSTER: readonly RosterEntry[] = [
  { id: 'gorrum', name: 'Gorrum', title: 'Golem đá', world: 'wild', heroClass: 'tank' },
  { id: 'atlas7', name: 'Atlas-7', title: 'Robot hộ vệ', world: 'machine', heroClass: 'tank' },
  { id: 'thietnguu', name: 'Thiết Ngưu', title: 'Võ tăng', world: 'east', heroClass: 'tank' },
  { id: 'aldric', name: 'Aldric', title: 'Hiệp sĩ thánh', world: 'light', heroClass: 'fighter' },
  { id: 'ragna', name: 'Ragna', title: 'Thợ săn bộ lạc', world: 'wild', heroClass: 'fighter' },
  { id: 'kharzul', name: 'Kharzul', title: 'Kiếm quỷ', world: 'abyss', heroClass: 'fighter' },
  { id: 'kage', name: 'Kage', title: 'Ninja', world: 'east', heroClass: 'assassin' },
  { id: 'vesk', name: 'Vesk', title: 'Bóng ma', world: 'abyss', heroClass: 'assassin' },
  { id: 'ion', name: 'Ion', title: 'Android sát thủ', world: 'machine', heroClass: 'assassin' },
  { id: 'pyra', name: 'Pyra', title: 'Hỏa pháp sư', world: 'light', heroClass: 'mage' },
  { id: 'nguyetco', name: 'Nguyệt Cơ', title: 'Băng pháp sư', world: 'east', heroClass: 'mage' },
  { id: 'morghul', name: "Mor'Ghul", title: 'Chiêu hồn sư', world: 'abyss', heroClass: 'mage' },
  { id: 'elara', name: 'Elara', title: 'Cung thủ elf', world: 'wild', heroClass: 'marksman' },
  { id: 'rex', name: 'Rex', title: 'Lính đánh thuê', world: 'machine', heroClass: 'marksman' },
  { id: 'lumen', name: 'Lumen', title: 'Xạ thủ thánh quang', world: 'light', heroClass: 'marksman' },
];

/** Roster grouped by class in display order (3 per class). */
export function rosterByClass(roster: readonly RosterEntry[] = ROSTER): { heroClass: HeroClass; heroes: RosterEntry[] }[] {
  return CLASS_ORDER.map((heroClass) => ({ heroClass, heroes: roster.filter((r) => r.heroClass === heroClass) }));
}

/** True when the hero has a real HeroDef (selectable). */
export function isPlayable(id: string, heroes: Readonly<Record<string, HeroDef>>): boolean {
  return Object.prototype.hasOwnProperty.call(heroes, id);
}

/** Saved choice if it is still playable, else the first playable roster hero, else ''. */
export function resolveSelection(saved: string | null | undefined, heroes: Readonly<Record<string, HeroDef>>, roster: readonly RosterEntry[] = ROSTER): string {
  if (saved && isPlayable(saved, heroes)) return saved;
  return roster.find((r) => isPlayable(r.id, heroes))?.id ?? '';
}

export const DIFFICULTY_LABEL: Readonly<Record<HeroDef['difficulty'], string>> = { easy: 'Dễ chơi', specialist: 'Chuyên biệt', hard: 'Khó' };

/** Level-1 stats lines for the hero detail panel: class base stats plus the hero's flat overrides. */
export function heroStatLines(def: Pick<HeroDef, 'heroClass' | 'statOverrides'>): string[] {
  const s = { ...CLASS_BASE_STATS[def.heroClass].base, ...(def.statOverrides ?? {}) };
  const r = (n: number): number => Math.round(n);
  return [
    `Máu ${r(s.maxHp)}`,
    `Công ${r(s.ad)}`,
    `Giáp ${r(s.armor)}`,
    `Kháng phép ${r(s.mr)}`,
    `Tốc đánh ${s.attackSpeed.toFixed(2)}`,
    `Tầm đánh ${r(s.attackRange)}`,
    `Tốc chạy ${r(s.moveSpeed)}`,
  ];
}
