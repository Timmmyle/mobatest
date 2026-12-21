/** Pure logic for the "server is starting" wait screen in BootScene (no Phaser, unit-tested). */

/** Typical cold start of a free-tier server; the bar fills toward this and then creeps. */
export const WAKE_EXPECTED_MS = 50_000;
export const WAKE_TIP_MS = 6_000;

export const WAKE_TIPS: readonly string[] = [
  'Mẹo: giữ Tab để xem bảng điểm của cả hai đội.',
  'Mẹo: bấm B để về nhà hồi máu và mua đồ.',
  'Mẹo: bấm P để mở cửa hàng khi đang ở nhà.',
  'Mẹo: đứng trong bụi cỏ thì địch không nhìn thấy bạn.',
  'Mẹo: để lính đi trước khi vào tầm bắn của trụ địch.',
  'Mẹo: hạ boss Vết Nứt để có thêm lính mạnh đẩy đường.',
  'Mẹo: phòng riêng có mã phòng, gửi mã cho bạn bè để chơi cùng.',
];

/**
 * Progress 0..1 for the wait bar: ease-out to 90% at the expected time, then crawl toward 99%
 * (never "done" until the server really answers).
 */
export function wakeProgress(elapsedMs: number, expectedMs = WAKE_EXPECTED_MS): number {
  if (elapsedMs <= 0) return 0;
  const t = elapsedMs / expectedMs;
  if (t <= 1) return 0.9 * (1 - (1 - t) ** 2);
  return Math.min(0.99, 0.9 + 0.09 * (1 - Math.exp(-(t - 1))));
}

export function wakeTip(elapsedMs: number): string {
  const i = Math.floor(Math.max(0, elapsedMs) / WAKE_TIP_MS) % WAKE_TIPS.length;
  return WAKE_TIPS[i]!;
}

/** "Đã chờ 12 giây" style label. */
export function wakeElapsedLabel(elapsedMs: number): string {
  return `Đã chờ ${Math.floor(Math.max(0, elapsedMs) / 1000)} giây`;
}
