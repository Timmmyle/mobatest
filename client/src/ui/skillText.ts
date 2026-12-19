import type { Scalar, SkillDef } from '@rift/shared';

/** "70 / 110 / 150 / 190" with the current rank in brackets; a plain number when it does not vary. */
export function fmtScalar(v: Scalar | undefined, rank: number, div = 1, digits = 0): string {
  if (v === undefined) return '';
  const f = (n: number): string => {
    const x = n / div;
    return digits > 0 ? String(Math.round(x * 10 ** digits) / 10 ** digits) : String(Math.round(x));
  };
  if (typeof v === 'number') return f(v);
  return v.map((n, i) => (i === rank - 1 ? `[${f(n)}]` : f(n))).join(' / ');
}

const DAMAGE_TYPE_VI: Record<string, string> = { physical: 'vật lý', magic: 'phép', true: 'chuẩn' };

interface Found { label: string; base?: Scalar; ad?: Scalar; ap?: Scalar }

function scalarAt(v: Scalar | undefined, rank: number): number {
  if (v === undefined) return 0;
  if (typeof v === 'number') return v;
  return v[Math.max(0, Math.min(v.length - 1, rank - 1))] ?? 0;
}

/** Walks the action tree and collects damage / heal / shield amounts (data driven, no per-hero code). */
function collect(node: unknown, out: Found[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) collect(n, out);
    return;
  }
  const o = node as Record<string, unknown>;
  const type = o.type;
  if ((type === 'damage' || type === 'heal' || type === 'shield') && o.amount && typeof o.amount === 'object') {
    const a = o.amount as { base?: Scalar; adRatio?: Scalar; apRatio?: Scalar };
    const label =
      type === 'damage' ? `Sát thương ${DAMAGE_TYPE_VI[String(o.damageType)] ?? ''}`.trim() : type === 'heal' ? 'Hồi máu' : 'Khiên';
    if (a.base !== undefined || a.adRatio !== undefined || a.apRatio !== undefined) {
      out.push({ label, base: a.base, ad: a.adRatio, ap: a.apRatio });
    }
  } else if (type === 'dot' && o.amountPerTick && typeof o.amountPerTick === 'object') {
    const a = o.amountPerTick as { base?: Scalar; apRatio?: Scalar; adRatio?: Scalar };
    if (a.base !== undefined) out.push({ label: `Sát thương theo thời gian ${DAMAGE_TYPE_VI[String(o.damageType)] ?? ''}`.trim(), base: a.base, ad: a.adRatio, ap: a.apRatio });
  }
  for (const k of Object.keys(o)) if (k !== 'filter') collect(o[k], out);
}

/** Tooltip body: description, cooldown by rank and the main numbers by rank. */
export function describeSkill(def: SkillDef, rank: number): string[] {
  const lines = [def.description];
  lines.push(`Hồi chiêu: ${fmtScalar(def.cooldownMs, rank, 1000, 1)} giây`);
  if (def.castTimeMs) lines.push(`Thời gian niệm: ${def.castTimeMs / 1000} giây`);
  const found: Found[] = [];
  collect(def.actions, found);
  const seen = new Set<string>();
  for (const f of found) {
    let text = `${f.label}: ${fmtScalar(f.base, rank)}`;
    if (f.base === undefined) text = `${f.label}:`;
    if (f.ad !== undefined) text += ` +${Math.round(scalarAt(f.ad, rank) * 100)}% AD`;
    if (f.ap !== undefined) text += ` +${Math.round(scalarAt(f.ap, rank) * 100)}% AP`;
    if (seen.has(text)) continue;
    seen.add(text);
    lines.push(text);
    if (seen.size >= 3) break;
  }
  return lines;
}

/** Cooldown in ms at a rank (rank 0 uses the first value). */
export function cooldownAt(def: SkillDef, rank: number): number {
  return scalarAt(def.cooldownMs, Math.max(1, rank));
}
