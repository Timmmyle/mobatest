import type { HeroDef } from '../types';

/** Elara: elf archer, specialist marksman. Numbers per GAME_DESIGN §6. */
export const elara: HeroDef = {
  id: 'elara',
  name: 'Elara',
  title: 'Cung thủ elf',
  world: 'wild',
  heroClass: 'marksman',
  difficulty: 'specialist',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'ranged', projectileSpeed: 1500, windupMs: 200 },
  passive: {
    id: 'elara_p',
    name: 'Con của rừng',
    description: 'Khi ở trong rừng, Elara tăng 15% tốc độ chạy.',
    statMods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.15, condition: { casterInJungle: true } }],
  },
  skills: [
    {
      id: 'elara_1',
      slot: 1,
      name: 'Mưa tên',
      description: 'Trút mưa tên xuống vùng bán kính 220px, gây sát thương vật lý và làm chậm 30% trong 1.2 giây.',
      maxRank: 4,
      cooldownMs: [8000, 7500, 7000, 6500],
      targeting: 'point',
      castRange: 700,
      castTimeMs: 200,
      indicator: { shape: 'circle', radius: 220, range: 700 },
      actions: [
        {
          kind: 'circle',
          radius: 220,
          at: 'point',
          filter: { team: 'enemy' },
          fx: 'arrowRain',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [60, 100, 140, 180], adRatio: 0.7 } },
            { type: 'status', status: 'slow', power: 0.3, durationMs: 1200 },
          ],
        },
      ],
    },
    {
      id: 'elara_2',
      slot: 2,
      name: 'Nhảy lùi',
      description: 'Nhảy lùi 350px ngược hướng con trỏ, tăng 25% tốc độ chạy trong 2 giây.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'direction',
      castRange: 350,
      indicator: { shape: 'line', length: 350, width: 44 },
      actions: [
        { kind: 'dash', to: 'awayFromAim', distance: 350, speed: 1400 },
        {
          kind: 'self',
          effects: [
            {
              type: 'buff',
              key: 'elara_2',
              durationMs: 2000,
              mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.25 }],
            },
          ],
        },
      ],
    },
    {
      id: 'elara_3',
      slot: 3,
      name: 'Tên rừng thiêng',
      description: 'Bắn mũi tên bay 2500px, gây sát thương và trói chặt mục tiêu đầu tiên trúng trong 1.5 giây.',
      maxRank: 2,
      cooldownMs: [85000, 68000],
      targeting: 'direction',
      castRange: 2500,
      castTimeMs: 300,
      indicator: { shape: 'line', length: 2500, width: 70 },
      actions: [
        {
          kind: 'projectile',
          speed: 2000,
          range: 2500,
          radius: 35,
          filter: { team: 'enemy' },
          fx: 'sacredArrow',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [150, 250], adRatio: 1.0 } },
            { type: 'status', status: 'root', durationMs: 1500, fx: 'vines' },
          ],
        },
      ],
    },
  ],
};
