import type { AnnounceEvent } from '@rift/shared';

export interface BannerSpec {
  text: string;
  /** CSS color of the text. */
  color: string;
}

const BUFF_NAME: Record<string, string> = { red: 'Huyết Hỏa', blue: 'Tâm Lam' };

/**
 * Vietnamese center-screen banner for a server announce event, from the local team's point of view.
 * Returns null for events that do not need a banner. `nameOf` resolves a hero id to its display name.
 */
export function bannerFor(ev: AnnounceEvent, myTeam: string | null, nameOf: (id: string | undefined) => string): BannerSpec | null {
  const ally = ev.team !== undefined && ev.team === myTeam;
  switch (ev.kind) {
    case 'towerDestroyed':
      // `team` = owner of the destroyed tower.
      return ally ? { text: 'Trụ của phe ta đã bị phá!', color: '#fca5a5' } : { text: 'Đã phá một trụ của địch!', color: '#fde047' };
    case 'bossSpawned':
      return { text: 'Ma Long Vết Nứt xuất hiện!', color: '#e9d5ff' };
    case 'bossKilled':
      return ally ? { text: 'Phe ta đã hạ Ma Long Vết Nứt!', color: '#fde047' } : { text: 'Địch đã hạ Ma Long Vết Nứt!', color: '#fca5a5' };
    case 'buffTaken': {
      const buff = BUFF_NAME[ev.targetId ?? ''] ?? 'buff rừng';
      const who = nameOf(ev.actorId);
      return ally ? { text: `${who} nhận ${buff}`, color: '#93c5fd' } : { text: `Địch (${who}) nhận ${buff}`, color: '#fca5a5' };
    }
    case 'heraldSpawned':
      return ally ? { text: 'Sứ Giả của phe ta xuất hiện!', color: '#93c5fd' } : { text: 'Sứ Giả của địch xuất hiện!', color: '#fca5a5' };
    case 'firstBlood':
      return { text: 'Máu đầu tiên!', color: '#fca5a5' };
    default:
      return null;
  }
}
