/*
 * Builds a 60 s vertical (1080x1920) "new skins" video: three heroes, each with card, movement, 3 skills, combat.
 * Part 1: Gorrum, Aldric, Kage. Part 2: Pyra, Elara, ATLAS-7.
 *   node tools/video/skins.mjs --ffmpeg <ffmpeg.exe> --src <folder with recordings> [--part 2] [--only 3,4] [--jobs 3]
 * Output: marketing/rift-clash-skins.mp4 (part 2: -skins-2.mp4). Segments are cached in marketing/.work-skins[-2].
 * All crops stay inside y 132..980 of the recording: no browser tabs, no HUD. Recording audio is never used.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const FFMPEG = arg('ffmpeg', 'ffmpeg');
const SRC = arg('src', '.');
const ONLY = arg('only', '').split(',').filter(Boolean).map(Number);
const JOBS = Number(arg('jobs', 3));
const ROOT = resolve(import.meta.dirname, '../..');
const OUT = join(ROOT, 'marketing');
const PART = Number(arg('part', 1));
const SUFFIX = PART === 1 ? '' : `-${PART}`;
const WORK = join(OUT, `.work-skins${SUFFIX}`);
const URL_TEXT = arg('url', 'rift-class.vercel.app');

/** Colours are ASS &HBBGGRR. cell = front view inside preview.png; scale = integer upscale so pixels stay crisp. */
const HEROES = {
  gorrum: { file: '2026-12-24 12-55-14.mp4', name: 'GORRUM', title: 'Golem đá', color: '&H0036A5FF', cell: '512:512:0:0', scale: 2 },
  aldric: { file: '2026-12-24 12-54-07.mp4', name: 'ALDRIC', title: 'Hiệp sĩ thánh', color: '&H004CC9F2', cell: '512:512:0:0', scale: 3 },
  kage: { file: '2026-12-24 13-19-27.mp4', name: 'KAGE', title: 'Ninja bóng đêm', color: '&H00B4D42D', cell: '288:336:0:0', scale: 4 },
  pyra: { file: '2026-12-24 13-20-49.mp4', name: 'PYRA', title: 'Hỏa pháp sư', color: '&H00268CFF', cell: '288:336:0:0', scale: 4 },
  elara: { file: '2026-12-24 13-21-58.mp4', name: 'ELARA', title: 'Cung thủ elf', color: '&H006BD96B', cell: '288:336:0:0', scale: 4 },
  atlas7: { file: '2026-12-25 09-41-24.mp4', name: 'ATLAS-7', title: 'Robot hộ vệ', color: '&H00F0DC5A', cell: '512:512:0:0', scale: 3 },
};
/** Heroes of the line-up shots: left, centre (behind), right, each with its integer pixel scale. */
const LINE = PART === 1 ? [['kage', 2], ['gorrum', 1.5], ['aldric', 1.5]] : [['pyra', 2], ['atlas7', 1.5], ['elara', 2]];

/** Game crop [width, centre x, centre y] in recording pixels; height is width * 1.25. */
const WIDE = [640, 1280, 570];
/** [hero, start s, duration s, crop, small caption, big caption]. Durations are multiples of 0.5 s (120 BPM beats). */
const PART_1 = [
  ['gorrum', 30.2, 1, WIDE, '', 'SKIN MỚI'], ['aldric', 29.9, 1, WIDE, '', 'SKIN MỚI'], ['kage', 14.6, 1, WIDE, '', 'SKIN MỚI'],
  ['lineup', 0, 2],
  ['gorrum', 7, 2, 'card'],
  ['gorrum', 7.5, 3.5, [480, 1280, 590], '', 'DI CHUYỂN'],
  ['gorrum', 23.1, 2, WIDE, 'CHIÊU 1', 'NÉM ĐÁ'],
  ['gorrum', 28.2, 2, [520, 1280, 590], 'CHIÊU 2', 'HÓA ĐÁ'],
  ['gorrum', 29.8, 2.5, WIDE, 'CHIÊU 3', 'ĐỘNG ĐẤT'],
  ['gorrum', 33.2, 2.5, [480, 1310, 550], '', 'COMBAT'], ['gorrum', 48.2, 1, [480, 1310, 550], '', 'COMBAT'], ['gorrum', 49.2, 1, [480, 1310, 550], '', 'HẠ GỤC!'],
  ['aldric', 5, 2, 'card'],
  ['aldric', 4.5, 3.5, [420, 1280, 590], '', 'DI CHUYỂN'],
  ['aldric', 24.4, 2, [520, 1290, 540], 'CHIÊU 1', 'CHÉM VÒNG CUNG'],
  ['aldric', 29.9, 2, WIDE, 'CHIÊU 2', 'XUNG PHONG'],
  ['aldric', 14.9, 2.5, [480, 1290, 630], 'CHIÊU 3', 'PHÁN XÉT'],
  ['aldric', 11.2, 2.5, [560, 1280, 590], '', 'COMBAT'], ['aldric', 38.6, 2, [520, 1260, 630], '', 'COMBAT'],
  ['kage', 3, 2, 'card'],
  ['kage', 2.3, 3.5, [400, 1280, 590], '', 'DI CHUYỂN'],
  ['kage', 10.1, 2, WIDE, 'CHIÊU 1', 'PHI TIÊU'],
  ['kage', 12.8, 2, [440, 1310, 580], 'CHIÊU 2', 'ẨN THÂN'],
  ['kage', 14.5, 2.5, [560, 1300, 580], 'CHIÊU 3', 'ÁM SÁT'],
  ['kage', 18, 3.5, [420, 1310, 590], '', 'COMBAT'], ['kage', 21.5, 1, [420, 1310, 590], '', 'HẠ GỤC!'],
  ['end', 0, 5.5],
];
const PART_2 = [
  ['pyra', 15.6, 1, [640, 1420, 560], '', 'SKIN MỚI'], ['elara', 7.2, 1, [640, 1360, 560], '', 'SKIN MỚI'], ['atlas7', 25.5, 1, WIDE, '', 'SKIN MỚI'],
  ['lineup', 0, 2],
  ['pyra', 3, 2, 'card'],
  ['pyra', 2, 3.5, [420, 1280, 590], '', 'DI CHUYỂN'],
  ['pyra', 6.7, 2, [640, 1420, 560], 'CHIÊU 1', 'CẦU LỬA'],
  ['pyra', 8.3, 2, [640, 1420, 560], 'CHIÊU 2', 'TƯỜNG LỬA'],
  ['pyra', 14.7, 2.5, [640, 1420, 560], 'CHIÊU 3', 'THIÊN THẠCH'],
  ['pyra', 10.3, 3.5, [560, 1410, 560], '', 'COMBAT'], ['pyra', 17.7, 1, [520, 1400, 576], '', 'HẠ GỤC!'],
  ['elara', 2, 2, 'card'],
  ['elara', 0.8, 3.5, [420, 1280, 590], '', 'DI CHUYỂN'],
  ['elara', 6.6, 2, [640, 1360, 560], 'CHIÊU 1', 'MƯA TÊN'],
  ['elara', 8.3, 2, WIDE, 'CHIÊU 2', 'NHẢY LÙI'],
  ['elara', 11, 2.5, [640, 1470, 560], 'CHIÊU 3', 'TÊN RỪNG THIÊNG'],
  ['elara', 14, 3.5, [640, 1450, 560], '', 'COMBAT'], ['elara', 19.2, 1, [560, 1420, 602], '', 'HẠ GỤC!'],
  ['atlas7', 16, 2, 'card'],
  ['atlas7', 15, 3.5, [420, 1280, 590], '', 'DI CHUYỂN'],
  ['atlas7', 20.7, 2, [640, 1360, 560], 'CHIÊU 1', 'MÓC KÉO'],
  ['atlas7', 22.6, 2, [520, 1290, 560], 'CHIÊU 2', 'LÁ CHẮN NĂNG LƯỢNG'],
  ['atlas7', 25.2, 2.5, WIDE, 'CHIÊU 3', 'ÉP XUNG'],
  ['atlas7', 27.7, 3.5, [480, 1285, 620], '', 'COMBAT'], ['atlas7', 33.6, 1, [480, 1285, 620], '', 'HẠ GỤC!'],
  ['end', 0, 5.5],
];
const SHOTS = PART === 1 ? PART_1 : PART_2;

let at = 0;
const TIMELINE = SHOTS.map(([hero, start, dur, crop, small, big]) => { const s = { hero, start, dur, crop, small, big, at }; at += dur; return s; });
const TOTAL = at;
const END = TIMELINE.at(-1).at;
const LINEUP = TIMELINE.find((s) => s.hero === 'lineup').at;
const CARDS = TIMELINE.filter((s) => s.crop === 'card');

const stamp = (s) => { const cs = Math.round(s * 100); return `0:${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };

function writeCaptions() {
  const style = (name, size, color) => `Style: ${name},Segoe UI Black,${size},${color},${color},&H001F1315,&H80000000,0,0,0,0,100,100,1,0,1,8,4,5,40,40,40,1`;
  const line = (from, to, st, x, y, text, fx = '\\fscx135\\fscy135\\t(0,130,\\fscx100\\fscy100)') => `Dialogue: 0,${stamp(from)},${stamp(to)},${st},,0,0,0,,{\\pos(${x},${y})${fx}}${text}`;
  const rows = [
    line(LINEUP, LINEUP + 2, 'Big', 540, 330, '3 TƯỚNG'),
    line(LINEUP + 0.5, LINEUP + 2, 'Cap', 540, 480, PART === 1 ? 'DIỆN MẠO MỚI' : `DIỆN MẠO MỚI - P${PART}`),
    line(END, TOTAL, 'Title', 540, 330, 'RIFT CLASH'),
    line(END + 0.5, TOTAL, 'Cap', 540, 1220, 'BẠN CHỌN AI?'),
    line(END + 1.5, TOTAL, 'Url', 540, 1330, URL_TEXT),
    line(END + 2, TOTAL, 'Small', 540, 1430, 'Chơi miễn phí ngay trên trình duyệt', '\\fad(250,0)'),
  ];
  for (const s of TIMELINE) {
    const h = HEROES[s.hero]; if (!h) continue;
    const to = s.at + s.dur, c = `\\1c${h.color}&`;
    if (s.crop === 'card') {
      rows.push(line(s.at, to, 'Name', 540, 330, `{${c}}${h.name}`), line(s.at + 0.25, to, 'Cap', 540, 500, h.title.toUpperCase()));
      continue;
    }
    const repeats = TIMELINE[TIMELINE.indexOf(s) - 1]?.big === s.big; // same caption as the previous shot: no second pop
    if (s.small) rows.push(line(s.at, to, 'Step', 540, 105, `{${c}}${s.small}`, ''));
    rows.push(line(s.at, to, s.small ? 'Cap' : 'Big', 540, s.small ? 205 : 180, s.big.length > 16 ? `{\\fs72}${s.big}` : s.big, repeats ? '' : undefined));
    if (s.at > LINEUP) rows.push(line(s.at, to, 'Tag', 540, 1705, `{${c}}${h.name}`, ''));
  }
  const styles = [style('Big', 130, '&H00FFFFFF'), style('Cap', 88, '&H00FFFFFF'), style('Step', 60, '&H00FFFFFF'), style('Name', 210, '&H00FFFFFF'),
    style('Title', 160, '&H004CC9F2'), style('Url', 66, '&H004CC9F2'), style('Small', 44, '&H00E1D5CB'), style('Tag', 64, '&H00FFFFFF')];
  writeFileSync(join(WORK, 'caps.ass'), `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${rows.join('\n')}
`, 'utf8');
}

/** Original 120 BPM chiptune (Dm Bb F C); drums drop out for each hero card, then hit again on the movement shot. */
function writeMusic() {
  const sr = 44100, n = Math.floor(TOTAL * sr), mix = new Float32Array(n);
  let seed = 11;
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const add = (t0, dur, f) => { const a = Math.floor(t0 * sr), b = Math.min(n, a + Math.floor(dur * sr)); for (let i = Math.max(0, a); i < b; i++) mix[i] += f((i - a) / sr); };
  const square = (f, t, duty = 0.5) => ((f * t) % 1 < duty ? 1 : -1);
  const kick = (t0, g = 0.75) => add(t0, 0.28, (t) => g * Math.exp(-t * 14) * Math.sin(2 * Math.PI * (48 * t + 5.5 * (1 - Math.exp(-t * 32)))));
  const snare = (t0) => add(t0, 0.18, (t) => 0.3 * Math.exp(-t * 22) * noise() + 0.16 * Math.exp(-t * 26) * Math.sin(2 * Math.PI * 190 * t));
  const hiss = (t0, dur, g, decay) => { let p = 0; add(t0, dur, (t) => { const x = noise(), y = x - p; p = x; return g * Math.exp(-t * decay) * y; }); };
  const chords = [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]];
  const lead = [74, 0, 77, 81, 0, 79, 77, 74, 74, 0, 70, 74, 0, 77, 79, 77, 81, 0, 77, 72, 0, 77, 79, 81, 79, 0, 76, 72, 0, 76, 74, 72];
  const onCard = (t) => CARDS.some((c) => t >= c.at && t < c.at + c.dur);
  for (let b = 0; b * 0.5 < TOTAL; b++) {
    const t = b * 0.5, ch = chords[Math.floor(b / 4) % 4], calm = onCard(t), outro = t >= END + 3;
    if (!calm && !outro) { kick(t); if (b % 2) snare(t); hiss(t + 0.25, 0.05, 0.09, 80); hiss(t + 0.125, 0.05, 0.05, 80); hiss(t + 0.375, 0.05, 0.05, 80); }
    if (!outro) for (let k = 0; k < 2; k++) add(t + k * 0.25, 0.22, (x) => 0.13 * Math.exp(-x * 5) * square(hz(ch[0] - 12 + (k ? 12 : 0)), x));
    for (let k = 0; k < 4; k++) { const m = ch[(b * 4 + k) % 3] + 12 * (k % 2) + 12; add(t + k * 0.125, 0.12, (x) => (calm || outro ? 0.055 : 0.035) * Math.exp(-x * 14) * square(hz(m), x, 0.25)); }
    if (t >= LINEUP && !calm && !outro) for (let k = 0; k < 2; k++) { const m = lead[(b * 2 + k) % lead.length]; if (m) add(t + k * 0.25, 0.26, (x) => 0.08 * Math.exp(-x * 5) * square(hz(m) * (1 + 0.004 * Math.sin(38 * x)), x)); }
  }
  for (const s of TIMELINE) if (s.crop === 'card' || s.at <= LINEUP || s.hero === 'end') { kick(s.at, 0.9); hiss(s.at, 1.2, 0.2, 4); }
  for (const c of CARDS) add(c.at + c.dur - 0.75, 0.75, (t) => 0.14 * (t / 0.75) ** 2 * noise()); // riser into the movement shot
  const pcm = Buffer.alloc(44 + n * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + n * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(sr, 24); pcm.writeUInt32LE(sr * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.tanh(mix[i] * 1.1) * 30000 * Math.min(1, (n - i) / sr / 1.5)), 44 + i * 2);
  writeFileSync(join(WORK, 'music.wav'), pcm);
}

function run(args) {
  return new Promise((ok, fail) => {
    const p = spawn(FFMPEG, ['-v', 'error', '-y', ...args], { cwd: WORK, stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('error', fail);
    p.on('close', (c) => (c === 0 ? ok() : fail(new Error(`ffmpeg exited ${c}: ${args.join(' ')}`))));
  });
}

const BG = (dim) => `crop=478:850:1041:132,scale=108:192,gblur=sigma=5,scale=1080:1920,eq=brightness=${dim}:saturation=1.1`;
const still = (path, dur) => ['-loop', '1', '-framerate', '60', '-t', String(dur), '-i', path];
/** Front view sprite from input i, at an integer scale; Aldric's preview has no shield, so the in-game part is added. */
function sprite(hero, i, shieldInput, scale, out) {
  const cut = `crop=${HEROES[hero].cell}`;
  const up = `scale=iw*${scale}:ih*${scale}:flags=neighbor[${out}]`;
  return hero === 'aldric'
    ? `[${i}:v]format=rgba,${cut}[ac];[${shieldInput}:v]format=rgba,scale=104:120:flags=neighbor[sh];[ac][sh]overlay=280:325:format=auto,${up}`
    : `[${i}:v]format=rgba,${cut},${up}`;
}
/** Sprite centred on (x, y), rising in at `delay` and then bobbing slightly. */
const place = (x, y, delay) => `overlay=x=${x}-w/2:y='${y}-h/2+if(lt(t,${delay}),2000,900*exp(-(t-${delay})*16))+10*sin(t*6)':eval=frame:format=auto`;
const preview = (hero) => join(ROOT, 'art', hero, hero === 'atlas7' ? 'preview_front.png' : 'preview.png');
const SHIELD = join(ROOT, 'client/public/heroes/aldric/parts/shield.png');

function build(s) {
  const caps = `setpts=PTS+${s.at}/TB,ass=caps.ass,setpts=PTS-${s.at}/TB,format=yuv420p[v]`;
  const flash = 'fade=t=in:st=0:d=0.1:color=white';
  if (s.hero === 'lineup' || s.hero === 'end') {
    const y = s.hero === 'end' ? 760 : 1020, f = join(SRC, HEROES.gorrum.file);
    const [left, mid, right] = LINE;
    return [['-ss', '9', '-t', String(s.dur), '-i', join(SRC, HEROES[PART === 1 ? 'gorrum' : 'pyra'].file), ...LINE.flatMap(([hero]) => still(preview(hero), s.dur)), ...still(SHIELD, s.dur)],
      `[0:v]fps=60,${BG(-0.3)}[bg];${sprite(left[0], 1, 4, left[1], 'l')};${sprite(mid[0], 2, 4, mid[1], 'm')};${sprite(right[0], 3, 4, right[1], 'r')};`
      + `[bg][m]${place(540, y - 40, 0)}[x];[x][l]${place(205, y + 60, 0.25)}[z];[z][r]${place(875, y + 60, 0.5)},${flash},${caps}`];
  }
  const h = HEROES[s.hero], input = ['-ss', String(s.start), '-t', String(s.dur), '-i', join(SRC, h.file)];
  if (s.crop === 'card') {
    const shield = s.hero === 'aldric' ? still(SHIELD, s.dur) : [];
    return [[...input, ...still(preview(s.hero), s.dur), ...shield], `[0:v]fps=60,${BG(-0.25)}[bg];${sprite(s.hero, 1, 2, h.scale, 'p')};[bg][p]${place(540, 1060, 0)},${flash},${caps}`];
  }
  const [w, cx, cy] = s.crop, ch = w * 1.25;
  if (cy - ch / 2 < 132 || cy + ch / 2 > 980) throw new Error(`crop leaves the game area: ${s.hero} ${s.start}`);
  return [input, `[0:v]fps=60,split[a][b];[a]${BG(-0.22)}[bg];[b]crop=${w}:${ch}:${cx - w / 2}:${cy - ch / 2},`
    + `scale=w='2*trunc(540*(1+0.08*exp(-t*7)))':h='2*trunc(675*(1+0.08*exp(-t*7)))':eval=frame:flags=bicubic[fg];[bg][fg]overlay=x=(W-w)/2:y=300+(1350-h)/2:eval=frame,${flash},${caps}`];
}

mkdirSync(WORK, { recursive: true });
writeCaptions();
writeMusic();
const todo = TIMELINE.map((s, i) => ({ s, i })).filter(({ i }) => !ONLY.length || ONLY.includes(i));
const seg = (i) => `seg${String(i).padStart(2, '0')}.mp4`;
const next = async () => {
  for (let x = todo.shift(); x; x = todo.shift()) {
    const [inputs, filter] = build(x.s);
    await run(['-threads', '2', ...inputs, '-filter_complex_threads', '2', '-filter_complex', filter, '-map', '[v]', '-an', '-frames:v', String(Math.round(x.s.dur * 60)),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-threads', '2', '-r', '60', '-video_track_timescale', '15360', seg(x.i)]);
  }
};
await Promise.all(Array.from({ length: JOBS }, next));
writeFileSync(join(WORK, 'list.txt'), TIMELINE.map((_, i) => `file '${seg(i)}'`).join('\n'));
await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'music.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(TOTAL), `../rift-clash-skins${SUFFIX}.mp4`]);
console.log(`done: ${TOTAL}s; shots at ${TIMELINE.map((s, i) => `${i}:${s.at}`).join(' ')}`);
