/*
 * Draws the environment pieces in one blocky hand: walls (whole and broken), grass, bushes, trees, towers and nexus.
 *   node art/tools/draw-blocks.mjs
 * Writes art/env/{ground,rocks,plants,buildings}/*.png and copies them to client/public/env/.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

const OUT = '#1F1A17';
const STONE = ['#4A413A', '#635850', '#7C6F64', '#92857A', '#A89A8C', '#C2B6A8'];
const LEAF = ['#24381F', '#35532B', '#426631', '#4F7A3A', '#66913F', '#7FA650', '#A8C86A'];
const WOOD = ['#3A2A1C', '#5E4129', '#86603B', '#B08858'];
const GOLD = ['#A86F12', '#E0A526', '#FFDF7A'];
const TEAM = { blue: ['#1E3A8A', '#3B82F6', '#93C5FD'], red: ['#7F1D1D', '#EF4444', '#FCA5A5'] };

class Pic {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Array(w * h).fill(null);
  }
  dot(x, y, c) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  rect(x, y, w, h, c) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, c);
    return this;
  }
  frame(x, y, w, h, c = OUT) {
    return this.rect(x, y, w, 1, c).rect(x, y + h - 1, w, 1, c).rect(x, y, 1, h, c).rect(x + w - 1, y, 1, h, c);
  }
  /** Stone block with a lit top-left and a dark bottom-right side. */
  block(x, y, w, h, [dark, mid, light]) {
    return this.rect(x, y, w, h, mid).rect(x, y, w, 1, light).rect(x, y, 1, h, light).rect(x, y + h - 1, w, 1, dark).rect(x + w - 1, y, 1, h, dark);
  }
  save(group, name) {
    const raw = Buffer.alloc((this.w * 4 + 1) * this.h);
    this.px.forEach((c, i) => {
      if (c) raw.writeUInt32BE(((parseInt(c.slice(1), 16) << 8) | 0xff) >>> 0, Math.floor(i / this.w) * (this.w * 4 + 1) + 1 + (i % this.w) * 4);
    });
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0);
    head.writeUInt32BE(this.h, 4);
    head[8] = 8;
    head[9] = 6;
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    const file = join(ROOT, 'art', 'env', group, `${name}.png`);
    const game = join(ROOT, 'client', 'public', 'env', group);
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(game, { recursive: true });
    writeFileSync(file, png);
    copyFileSync(file, join(game, `${name}.png`));
  }
}

/** Repeatable noise 0..1. */
const rnd = (x, y, k) => {
  let h = (x * 374761393 + y * 668265263 + k * 1274126177) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};

// ── cliffs: square slabs on top, courses of square stones in front ──

const slab = [STONE[1], STONE[2], STONE[3]];
const paler = [STONE[1], STONE[3], STONE[4]];
const moss = (p, x, y) => p.rect(x, y, 6, 4, LEAF[3]).rect(x, y, 4, 2, LEAF[5]).rect(x + 6, y + 1, 2, 2, LEAF[3]);
const tops = [
  (p) => p.block(0, 0, 32, 32, slab).rect(6, 7, 5, 1, STONE[1]).rect(20, 21, 6, 1, STONE[1]).rect(21, 9, 3, 2, STONE[3]),
  (p) => p.block(0, 0, 16, 16, slab).block(16, 0, 16, 16, paler).block(0, 16, 32, 16, slab).rect(8, 23, 6, 1, STONE[1]),
  (p) => moss(moss(p.block(0, 0, 20, 32, slab).block(20, 0, 12, 14, slab).block(20, 14, 12, 18, paler), 3, 5), 11, 23),
];
tops.forEach((draw, i) => {
  const p = new Pic(32, 32);
  draw(p);
  p.save('rocks', `top_${i + 1}`);
});
function faceStones(p, v) {
  for (let row = 0; row < 4; row++) {
    const low = row === 3;
    for (let i = -1; i < 2; i++) {
      const pick = rnd((i + 2) % 2, row, v);
      const tones = low ? [OUT, STONE[0], STONE[1]] : pick < 0.3 ? [STONE[0], STONE[2], STONE[3]] : [STONE[0], STONE[1], STONE[2]];
      p.block(i * 16 + (row % 2) * 8, row * 8, 16, 8, tones);
    }
  }
}
for (let v = 1; v <= 3; v++) {
  const p = new Pic(32, 32);
  faceStones(p, v);
  if (v === 3) p.rect(5, 0, 7, 3, LEAF[3]).rect(7, 3, 3, 3, LEAF[3]).rect(5, 0, 5, 1, LEAF[5]).rect(21, 0, 4, 2, LEAF[3]);
  p.save('rocks', `face_${v}`);
}
new Pic(32, 32).rect(0, 0, 32, 1, OUT).rect(0, 1, 32, 2, STONE[5]).save('rocks', 'edge_n');
new Pic(32, 32).rect(0, 30, 32, 1, STONE[5]).rect(0, 31, 32, 1, OUT).save('rocks', 'edge_s');
new Pic(32, 32).rect(0, 0, 1, 32, OUT).rect(1, 0, 1, 32, STONE[4]).save('rocks', 'edge_w');
new Pic(32, 32).rect(31, 0, 1, 32, OUT).rect(30, 0, 1, 32, STONE[0]).save('rocks', 'edge_e');

// ── worn walls ──

/** Crack drawn as a stepped dark line with a lit lower edge. */
function crack(p, x, y, steps) {
  for (const [dx, dy] of steps) {
    const w = Math.max(1, Math.abs(dx));
    p.rect(dx < 0 ? x - w + 1 : x, y, w, 1, OUT).rect(x + dx - Math.sign(dx), y, 1, dy, OUT).dot(x + dx + 1, y + dy - 1, STONE[4]);
    x += dx - Math.sign(dx);
    y += dy;
  }
}
const rubble = (p, x, y, s) => p.rect(x, y, s + 1, s, OUT).rect(x + 1, y + 1, s - 1, 1, STONE[4]).rect(x + 1, y + 2, s - 1, s - 3, STONE[2]);
{
  const p = new Pic(32, 32);
  tops[0](p);
  crack(p, 9, 3, [[4, 5], [5, 4], [-3, 5], [6, 4], [4, 6]]);
  crack(p, 18, 12, [[5, 2], [4, 3]]);
  p.save('rocks', 'top_4');
}
{
  // Sunken, broken slab.
  const p = new Pic(32, 32);
  tops[1](p);
  p.rect(16, 4, 14, 12, OUT).rect(12, 9, 4, 7, OUT).rect(22, 1, 6, 3, OUT).rect(18, 8, 10, 7, '#2E2823').rect(14, 12, 4, 3, '#2E2823');
  p.rect(12, 16, 18, 1, STONE[4]).rect(30, 5, 1, 11, STONE[4]);
  rubble(p, 18, 9, 6);
  crack(p, 14, 15, [[-3, 5], [-4, 4], [3, 4]]);
  p.save('rocks', 'top_5');
}
{
  const p = new Pic(32, 32);
  faceStones(p, 1);
  crack(p, 12, 0, [[3, 6], [-4, 5], [5, 5], [3, 6], [-3, 5]]);
  crack(p, 11, 11, [[-4, 3], [-3, 4]]);
  p.save('rocks', 'face_4');
}
{
  // Hole where stones fell out, the stones lie at the foot.
  const p = new Pic(32, 32);
  faceStones(p, 2);
  // Whole stones are missing, one is broken in half.
  p.rect(8, 8, 16, 8, OUT).rect(16, 16, 13, 8, OUT).rect(19, 4, 7, 4, OUT).rect(12, 11, 11, 5, '#2E2823').rect(18, 16, 9, 6, '#2E2823');
  p.rect(8, 16, 8, 1, STONE[4]).rect(16, 24, 13, 1, STONE[4]).rect(24, 9, 1, 7, STONE[4]);
  rubble(p, 4, 26, 6);
  rubble(p, 13, 27, 5);
  rubble(p, 20, 25, 7);
  p.save('rocks', 'face_5');
}
rubble(rubble(new Pic(16, 10), 1, 3, 7), 9, 5, 5).save('rocks', 'rubble');

// ── ground: flat grass with a few square patches ──

for (let v = 1; v <= 4; v++) {
  const p = new Pic(32, 32).rect(0, 0, 32, 32, LEAF[2]);
  const wrap = (x, y, w, h, c) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.dot((x + i) % 32, (y + j) % 32, c);
  };
  // Patches of two boxes each, calmer in the first variants.
  for (let i = 0; i < 2 + (v > 2 ? 1 : 0); i++) {
    const x = Math.floor(rnd(i, v, 21) * 16) * 2;
    const y = Math.floor(rnd(i, v, 22) * 16) * 2;
    const c = '#3C5E2E';
    wrap(x, y, 10, 4, c);
    wrap(x + 3, y + 4, 9, 3, c);
  }
  for (let i = 0; i < 3 + v; i++) {
    const x = Math.floor(rnd(i, v, 23) * 32);
    const y = Math.floor(rnd(i, v, 24) * 32);
    // Tuft: three square blades.
    wrap(x, y + 2, 2, 3, LEAF[3]);
    wrap(x + 3, y, 2, 5, LEAF[3]);
    wrap(x + 6, y + 2, 2, 3, LEAF[3]);
    wrap(x + 3, y, 2, 1, LEAF[4]);
    wrap(x, y + 5, 8, 1, LEAF[1]);
  }
  p.save('ground', `grass_${v}`);
}
{
  const p = new Pic(32, 32).rect(0, 0, 32, 32, LEAF[1]);
  for (let i = 0; i < 5; i++) p.rect(Math.floor(rnd(i, 1, 31) * 24), Math.floor(rnd(i, 2, 31) * 28), 7, 3, LEAF[0]);
  p.save('ground', 'bush_floor');
}

// ── trees and bushes: crowns of leaf tufts ──

/** Trunk that flares into roots, with bark lines and a little grass at the foot. */
function trunk(p, cx, y, w, bottom) {
  const h = bottom - y;
  for (let j = 0; j < h; j++) {
    const t = j / (h - 1);
    const half = Math.round(w / 2 + (t > 0.45 ? ((t - 0.45) / 0.55) ** 2 * w * 0.75 : 0));
    p.rect(cx - half, y + j, half * 2, 1, OUT).rect(cx - half + 1, y + j, half * 2 - 2, 1, WOOD[1]);
    p.rect(cx - half + 1, y + j, Math.max(2, Math.round(half * 0.7)), 1, WOOD[2]).rect(cx + half - 1 - Math.round(half * 0.5), y + j, Math.round(half * 0.5), 1, WOOD[0]);
  }
  // Bark, gaps between the roots.
  p.rect(cx - 1, y + 2, 1, h - 7, WOOD[0]).rect(cx - w / 2 + 1, y + 5, 1, 5, WOOD[3]).rect(cx - Math.round(w * 0.55), bottom - 3, 2, 3, OUT).rect(cx + 1, bottom - 4, 2, 4, OUT);
  for (const dx of [-w - 3, -w + 1, w - 4, w + 1]) p.rect(cx + dx, bottom - 3, 1, 3, LEAF[4]).rect(cx + dx + 1, bottom - 5, 1, 5, LEAF[3]).rect(cx + dx + 2, bottom - 2, 1, 2, LEAF[4]);
}
/** One tuft of leaves: a lobed clump, lit from the top left, dark underneath. */
function tuft(p, cx, cy, [shade, dark, mid, light, tip], lit) {
  const rows = [[-2, 4], [-5, 10], [-6, 12], [-7, 14], [-7, 14], [-7, 14], [-6, 12]];
  const [body, hi] = lit > 1.3 ? [light, tip] : lit > 0.65 ? [mid, light] : [dark, mid];
  rows.forEach(([x, w], j) => p.rect(cx + x, cy - 5 + j, w, 1, body));
  // Three hanging leaf tips with dark gaps between them.
  p.rect(cx - 6, cy + 2, 4, 2, body).rect(cx - 1, cy + 2, 3, 3, body).rect(cx + 3, cy + 2, 3, 2, body);
  p.rect(cx - 7, cy + 1, 1, 2, shade).rect(cx - 6, cy + 4, 4, 1, shade).rect(cx - 2, cy + 2, 1, 3, shade).rect(cx - 1, cy + 5, 3, 1, shade).rect(cx + 2, cy + 2, 1, 3, shade).rect(cx + 3, cy + 4, 3, 1, shade).rect(cx + 6, cy + 1, 1, 2, shade);
  p.rect(cx - 4, cy - 4, 5, 2, hi).rect(cx - 5, cy - 2, 3, 2, hi).rect(cx + 2, cy - 3, 2, 1, hi);
}
/** One full crown of leaf tufts. `half(t)`: half width at height t (0 top, 1 bottom), 0..1. */
function foliage(p, cx, y, w, h, tones, half, line = OUT) {
  const leaf = new Pic(p.w, p.h);
  const rows = Math.round((h - 11) / 7);
  for (let r = rows; r >= 0; r--) {
    const t = r / rows;
    const reach = Math.max(0, (w / 2 - 8) * half(t));
    const n = Math.max(1, Math.round((reach * 2) / 10) + (reach > 4 ? 1 : 0));
    const cy = y + 5 + Math.round(t * (h - 11));
    // From the right to the left, so that the lit side lies on top.
    for (let i = n - 1; i >= 0; i--) {
      const x = n === 1 ? 0 : -reach + (i * 2 * reach) / (n - 1);
      const jx = Math.round((rnd(i, r, w) - 0.5) * 3);
      const jy = Math.round((rnd(i, r, h) - 0.5) * 5);
      tuft(leaf, cx + Math.round(x) + (Math.abs(x) < reach ? jx : 0), Math.max(y + 5, cy + jy), tones, 1.95 - t * 1.6 - (x / (w / 2)) * 0.45 + (rnd(i, r, 77) - 0.5) * 0.7);
    }
  }
  // Fill small gaps inside, then an outline around the whole crown.
  const at = (x, yy) => (x < 0 || yy < 0 || x >= p.w || yy >= p.h ? null : leaf.px[yy * p.w + x]);
  for (let yy = 0; yy < p.h; yy++) {
    for (let x = 0; x < p.w; x++) {
      if (at(x, yy)) p.dot(x, yy, at(x, yy));
      else if (at(x - 1, yy) || at(x + 1, yy) || at(x, yy - 1) || at(x, yy + 1)) p.dot(x, yy, line);
    }
  }
}
const OAK = [LEAF[0], LEAF[1], LEAF[2], LEAF[4], LEAF[5]];
const PALE = [LEAF[1], LEAF[2], LEAF[3], LEAF[5], LEAF[6]];
const PINE = [LEAF[0], LEAF[1], LEAF[2], LEAF[3], LEAF[4]];
{
  const p = new Pic(64, 88);
  trunk(p, 32, 58, 12, 88);
  foliage(p, 32, 2, 60, 66, OAK, (t) => Math.sqrt(Math.max(0.12, 1 - ((t - 0.52) / 0.56) ** 2)));
  p.save('plants', 'tree_1');
}
{
  const p = new Pic(64, 88);
  trunk(p, 32, 58, 14, 88);
  foliage(p, 32, 9, 62, 56, PALE, (t) => Math.sqrt(Math.max(0.2, 1 - ((t - 0.58) / 0.62) ** 2)));
  p.save('plants', 'tree_2');
}
{
  const p = new Pic(48, 88);
  trunk(p, 24, 66, 10, 88);
  foliage(p, 24, 2, 46, 72, PINE, (t) => 0.05 + Math.min(1, t * 1.15) * 0.95);
  p.save('plants', 'tree_pine');
}
{
  const p = new Pic(56, 72);
  const bar = (x, y, w, h) => p.rect(x, y, w, h, OUT).rect(x + 1, y + 1, w - 2, h - 2, WOOD[1]).rect(x + 1, y + 1, Math.min(w - 2, w > h ? w - 2 : 2), w > h ? 1 : h - 2, WOOD[2]);
  bar(8, 24, 6, 14);
  bar(8, 33, 17, 6);
  bar(42, 12, 6, 20);
  bar(33, 27, 15, 6);
  bar(30, 4, 6, 16);
  trunk(p, 28, 16, 12, 72);
  p.rect(22, 15, 12, 1, OUT).rect(23, 16, 10, 2, WOOD[3]);
  p.save('plants', 'tree_dead');
}

// Hedge layers with the same leaf tufts: 1 = low front row, 2 = middle, 3 = high back row.
for (const [i, tones, h] of [[1, PALE, 23], [2, OAK, 33], [3, PINE, 42]]) {
  const p = new Pic(48, 44);
  foliage(p, 24, 43 - h, 46, h, tones, (t) => Math.sqrt(Math.max(0.3, 1 - ((1 - t) / 1.05) ** 2)), LEAF[0]);
  p.save('plants', `bush_${i}`);
}

// ── buildings: stone boxes with a team-coloured roof ──

function wall(p, x, y, w, h, bw = 12) {
  p.rect(x, y, w, h, OUT);
  for (let row = 0; row * 7 < h - 1; row++) {
    for (let bx = -((row % 2) * bw) / 2; bx < w - 2; bx += bw) {
      const x0 = Math.max(0, bx);
      const x1 = Math.min(w - 2, bx + bw);
      const y0 = y + row * 7;
      const hh = Math.min(7, y + h - 1 - y0);
      const t = rnd(bx + bw, row, 11);
      p.block(x + 1 + x0, y0, x1 - x0, hh, t < 0.25 ? [STONE[0], STONE[3], STONE[4]] : [STONE[0], STONE[2], STONE[3]]);
    }
  }
}
/** Flat roof: stone rim around a team-coloured square. */
function roof(p, x, y, w, h, t, rim) {
  p.rect(x, y, w, h, OUT).rect(x + 1, y + 1, w - 2, h - 2, STONE[4]).rect(x + 1, y + 1, w - 2, 1, STONE[5]);
  p.rect(x + rim, y + rim, w - rim * 2, h - rim * 2, t[0]).rect(x + rim + 1, y + rim + 1, w - rim * 2 - 2, h - rim * 2 - 2, t[1]);
  p.rect(x + rim + 1, y + rim + 1, w - rim * 2 - 2, 2, t[2]);
}
/** Standing square crystal: lid and front, like every other box. */
function cube(p, x, y, w, top, front, t) {
  p.rect(x, y, w, top + front, OUT).rect(x + 1, y + 1, w - 2, top - 1, t[2]);
  p.rect(x + 1, y + top, w - 2, front - 1, t[1]).rect(x + w - 1 - Math.floor(w / 3), y + top, Math.floor(w / 3), front - 1, t[0]);
  p.rect(x + 2, y + top + 1, 2, Math.max(2, Math.floor(front / 2)), t[2]).rect(x + 2, y + 2, Math.floor(w / 3), 1, '#FFFFFF');
}
function banner(p, x, y, w, h, t) {
  p.rect(x, y, w, h, OUT).rect(x + 1, y, w - 2, h - 1, GOLD[1]).rect(x + 2, y, w - 4, h - 3, t[1]).rect(x + 2, y, 2, h - 3, t[2]).rect(x + w - 4, y, 2, h - 3, t[0]);
}
for (const [team, t] of Object.entries(TEAM)) {
  {
    const p = new Pic(56, 104);
    wall(p, 11, 44, 34, 50);
    wall(p, 7, 90, 42, 14, 14);
    p.rect(7, 90, 42, 1, OUT).rect(8, 91, 40, 2, STONE[5]);
    banner(p, 21, 54, 14, 30, t);
    // Overhanging head with a team lintel, square merlons, flat roof and the crystal.
    p.rect(7, 40, 42, 13, OUT).rect(8, 41, 40, 11, STONE[2]).rect(8, 41, 40, 4, t[1]).rect(8, 41, 40, 1, t[2]).rect(8, 45, 40, 1, t[0]).rect(8, 50, 40, 2, STONE[0]);
    roof(p, 7, 18, 42, 23, t, 4);
    for (const x of [7, 18, 30, 41]) p.rect(x, 34, 8, 9, OUT).rect(x + 1, 35, 6, 3, STONE[5]).rect(x + 1, 38, 6, 4, STONE[3]);
    p.rect(20, 25, 16, 8, OUT).rect(21, 26, 14, 3, GOLD[2]).rect(21, 29, 14, 3, GOLD[1]);
    cube(p, 21, 6, 14, 6, 17, t);
    p.save('buildings', `tower_${team}`);
  }
  {
    const p = new Pic(128, 168);
    wall(p, 12, 104, 104, 52, 16);
    p.rect(8, 152, 112, 16, OUT).rect(9, 153, 110, 5, STONE[4]).rect(9, 153, 110, 1, STONE[5]).rect(9, 158, 110, 9, STONE[1]).rect(9, 158, 110, 1, STONE[2]);
    p.rect(12, 104, 104, 9, OUT).rect(13, 105, 102, 7, t[1]).rect(13, 105, 102, 2, t[2]).rect(13, 110, 102, 2, t[0]);
    roof(p, 12, 50, 104, 55, t, 9);
    // Steps, gate and banners.
    p.rect(48, 122, 32, 36, OUT).rect(50, 124, 28, 34, STONE[4]).rect(53, 127, 22, 31, OUT).rect(54, 128, 20, 30, '#2E2823').rect(62, 128, 4, 30, t[0]);
    for (let i = 0; i < 3; i++) p.rect(44 - i * 3, 154 + i * 4, 40 + i * 6, 5, OUT).rect(45 - i * 3, 155 + i * 4, 38 + i * 6, 3, STONE[5 - i]);
    banner(p, 24, 116, 14, 32, t);
    banner(p, 90, 116, 14, 32, t);
    // Corner posts with gold tops.
    for (const [x, y] of [[12, 34], [104, 34], [12, 86], [104, 86]]) {
      p.rect(x, y, 12, 26, OUT).rect(x + 1, y + 1, 10, 6, GOLD[2]).rect(x + 1, y + 7, 10, 3, GOLD[1]).rect(x + 1, y + 10, 10, 15, STONE[2]).rect(x + 1, y + 10, 3, 15, STONE[4]).rect(x + 9, y + 10, 2, 15, STONE[0]);
    }
    // Stepped pedestal and the core.
    p.rect(40, 68, 48, 26, OUT).rect(41, 69, 46, 14, STONE[4]).rect(41, 69, 46, 1, STONE[5]).rect(41, 83, 46, 10, STONE[2]);
    p.rect(44, 66, 40, 12, OUT).rect(45, 67, 38, 6, GOLD[2]).rect(45, 73, 38, 4, GOLD[1]);
    cube(p, 46, 12, 36, 18, 44, t);
    p.save('buildings', `nexus_${team}`);
  }
}
/** Broken box: courses of stones missing towards the top, square rubble in front. */
function ruin(name, w, h, bw, seed) {
  const p = new Pic(w, h);
  const base = Math.floor(h * 0.45);
  const cols = Math.floor((w - 8) / bw);
  const x0 = Math.floor((w - cols * bw) / 2);
  for (let i = 0; i < cols; i++) {
    const up = Math.floor(rnd(i, 1, seed) * 3) * Math.floor(bw * 0.6);
    const y = h - base - up;
    p.rect(x0 + i * bw, y, bw, h - y, OUT).rect(x0 + i * bw + 1, y + 1, bw - 2, 5, STONE[4]).rect(x0 + i * bw + 1, y + 6, bw - 2, h - y - 7, STONE[2]).rect(x0 + i * bw + 1, y + 6, 2, h - y - 7, STONE[3]);
    for (let k = y + 13; k < h - 2; k += 8) p.rect(x0 + i * bw + 1, k, bw - 2, 1, STONE[0]);
  }
  for (let i = 0; i < cols; i++) {
    const s = 6 + Math.floor(rnd(i, 2, seed) * bw * 0.5);
    const x = x0 + Math.floor(rnd(i, 3, seed) * (cols * bw - s));
    p.rect(x, h - s, s, s, OUT).rect(x + 1, h - s + 1, s - 2, 2, STONE[5]).rect(x + 1, h - s + 3, s - 2, s - 4, STONE[3]);
  }
  p.save('buildings', name);
}
ruin('tower_ruin', 56, 40, 12, 4);
ruin('nexus_ruin', 128, 72, 18, 7);
