/*
 * Builds the vertical (1080x1920) highlight video for TikTok / Shorts / Reels from screen recordings.
 *   node tools/video/highlight.mjs --ffmpeg <ffmpeg.exe> --src <folder with recordings> [--only 3,4] [--jobs 2]
 * Output: marketing/rift-clash-highlight.mp4. Segments are cached in marketing/.work (delete to rebuild all).
 *
 * Every shot is cropped inside the game canvas (y >= 132), so browser tabs never show. Recording audio is not used
 * (it may contain other tabs or voice); the music is synthesized below, so there is nothing to license.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const FFMPEG = arg('ffmpeg', 'ffmpeg');
const SRC = arg('src', '.');
const ONLY = arg('only', '')?.split(',').filter(Boolean).map(Number);
const JOBS = Number(arg('jobs', 2));
const OUT = resolve(import.meta.dirname, '../../marketing');
const WORK = join(OUT, '.work');
const URL_TEXT = arg('url', 'rift-class.vercel.app');

const FILES = { old: '2026-12-20 11-11-06.mp4', mid: '2026-12-21 09-57-09.mp4', new: '2026-12-23 11-13-39.mp4' };

/** [file, start s, duration s, kind]. Durations are multiples of 0.5 s = one beat at 120 BPM. */
const SHOTS = [
  ['new', 22.2, 2], ['new', 25.9, 2],
  ['mid', 109.2, 1.5], ['new', 51.3, 1.5],
  ['old', 814, 2.5], ['old', 852, 2.5], ['old', 1324, 3],
  ['mid', 161, 1.5], ['old', 1233, 3],
  ['mid', 236, 2.5],
  ['new', 82.8, 1.5], ['new', 102, 1.5], ['mid', 331.2, 1.5],
  ['old', 2899.5, 2], ['old', 2913.5, 2], ['mid', 35.5, 2], ['old', 993.5, 2], ['old', 1566, 2.5],
  ['mid', 65, 1.5, 'ui'], ['old', 0.5, 2.5, 'ui'],
  ['old', 3153.5, 3], ['old', 3282.5, 2.5], ['old', 3285, 3.5, 'victory'],
  ['old', 1324, 6, 'end'],
];

let at = 0;
const TIMELINE = SHOTS.map(([file, start, dur, kind = 'play']) => { const s = { file, start, dur, kind, at }; at += dur; return s; });
const TOTAL = at;
const T = (i) => TIMELINE[i].at;

/** Captions: [from, to, text, style]. */
const CAPTIONS = [
  [0, T(1), 'MOBA 5V5', 'Big'],
  [T(1), T(2), 'CHƠI NGAY TRÊN\\NTRÌNH DUYỆT', 'Cap'],
  [T(2), T(4), 'KHÔNG CẦN\\NCÀI ĐẶT', 'Cap'],
  [T(4), T(7), 'GIAO TRANH TỔNG', 'Cap'],
  [T(7), T(9), 'SĂN BOSS MA LONG', 'Cap'],
  [T(9), T(10), 'PHÁ TRỤ ĐỊCH', 'Cap'],
  [T(10), T(13), '15 TƯỚNG', 'Big'],
  [T(13), T(18), 'MỖI TƯỚNG 3 CHIÊU\\NMỘT LỐI CHƠI', 'Cap'],
  [T(18), T(19), 'LÊN ĐỒ', 'Big'],
  [T(19), T(20), 'RỦ BẠN BÈ\\NBẰNG MÃ PHÒNG', 'Cap'],
  [T(20), T(22), 'PHÁ NHÀ CHÍNH', 'Cap'],
  [T(22), T(23), 'CHIẾN THẮNG!', 'Big'],
];

const stamp = (s) => { const cs = Math.round(s * 100); return `0:${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };

function writeCaptions() {
  const style = (name, size, color, align = 5) => `Style: ${name},Segoe UI Black,${size},${color},${color},&H001F1315,&H80000000,0,0,0,0,100,100,1,0,1,8,4,${align},40,40,40,1`;
  const line = (from, to, st, text) => `Dialogue: 0,${stamp(from)},${stamp(to)},${st},,0,0,0,,${text}`;
  const pop = '\\fscx135\\fscy135\\t(0,130,\\fscx100\\fscy100)';
  const end = T(23);
  const rows = [
    ...CAPTIONS.map(([a, b, text, st]) => line(a, b, st, `{\\pos(540,190)${pop}}${text}`)),
    line(0, end, 'Tag', '{\\pos(540,1700)}RIFT CLASH'),
    line(end, TOTAL, 'Title', `{\\pos(540,560)${pop}}RIFT`),
    line(end + 0.25, TOTAL, 'Title2', `{\\pos(540,780)${pop}}CLASH`),
    line(end + 0.75, TOTAL, 'Cap', `{\\pos(540,990)${pop}}CHƠI MIỄN PHÍ`),
    line(end + 1.25, TOTAL, 'Url', `{\\pos(540,1130)${pop}}${URL_TEXT}`),
    line(end + 2, TOTAL, 'Small', '{\\pos(540,1250)\\fad(250,0)}Mở link là chơi, không cần tài khoản'),
  ];
  writeFileSync(join(WORK, 'caps.ass'), `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${[style('Big', 140, '&H004CC9F2'), style('Cap', 88, '&H00FFFFFF'), style('Title', 250, '&H004CC9F2'), style('Title2', 250, '&H00FFFFFF'), style('Url', 56, '&H004CC9F2'), style('Small', 42, '&H00E1D5CB'), style('Tag', 54, '&H004CC9F2')].join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${rows.join('\n')}
`, 'utf8');
}

/** 120 BPM chiptune (Am F C G) with a breakdown before the finale. 44.1 kHz mono, 16 bit. */
function writeMusic() {
  const sr = 44100, n = Math.floor(TOTAL * sr), mix = new Float32Array(n), beat = 0.5;
  let seed = 7;
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const add = (t0, dur, f) => { const a = Math.floor(t0 * sr), b = Math.min(n, a + Math.floor(dur * sr)); for (let i = Math.max(0, a); i < b; i++) mix[i] += f((i - a) / sr); };
  const square = (f, t, duty = 0.5) => ((f * t) % 1 < duty ? 1 : -1);
  const kick = (t0, g = 0.75) => add(t0, 0.28, (t) => g * Math.exp(-t * 14) * Math.sin(2 * Math.PI * (48 * t + 5.5 * (1 - Math.exp(-t * 32)))));
  const snare = (t0) => add(t0, 0.18, (t) => 0.3 * Math.exp(-t * 22) * noise() + 0.16 * Math.exp(-t * 26) * Math.sin(2 * Math.PI * 190 * t));
  const hat = (t0, g = 0.09) => { let p = 0; add(t0, 0.05, (t) => { const x = noise(), y = x - p; p = x; return g * Math.exp(-t * 80) * y; }); };
  const crash = (t0, g = 0.2) => { let p = 0; add(t0, 1.2, (t) => { const x = noise(), y = x - p; p = x; return g * Math.exp(-t * 4) * y; }); };
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const lead = [76, 0, 74, 72, 0, 72, 74, 76, 77, 0, 76, 72, 0, 69, 72, 0, 79, 0, 76, 72, 0, 76, 74, 72, 74, 0, 71, 74, 0, 79, 77, 74];
  const breakFrom = T(18), finale = T(20), victory = T(22), end = T(23);
  for (let b = 0; b * beat < TOTAL; b++) {
    const t = b * beat, bar = Math.floor(b / 4), ch = chords[bar % 4];
    const quiet = t >= breakFrom && t < finale, outro = t >= end + 2;
    if (!quiet && !outro) { kick(t); if (b % 2) snare(t); hat(t + 0.25); if (t >= T(2)) { hat(t + 0.125, 0.05); hat(t + 0.375, 0.05); } }
    else if (b % 2 === 0) kick(t, 0.4);
    if (!outro) for (let k = 0; k < 2; k++) add(t + k * 0.25, 0.22, (x) => 0.13 * Math.exp(-x * 5) * square(hz(ch[0] - 24 + (k ? 12 : 0)), x));
    for (let k = 0; k < 4; k++) { const note = ch[(b * 4 + k) % 3] + 12 * (k % 2) + 12; add(t + k * 0.125, 0.12, (x) => (quiet || outro ? 0.05 : 0.035) * Math.exp(-x * 14) * square(hz(note), x, 0.25)); }
    if (t >= T(4) && !quiet && !outro) for (let k = 0; k < 2; k++) { const m = lead[(b * 2 + k) % lead.length]; if (m) add(t + k * 0.25, 0.26, (x) => 0.085 * Math.exp(-x * 5) * square(hz(m) * (1 + 0.004 * Math.sin(38 * x)), x, 0.5)); }
  }
  for (const i of [0, 4, 7, 10, 13, 20, 22, 23]) crash(T(i));
  for (const i of [0, 1, 2, 10, 11, 12]) add(T(i) + 0.3, 0.35, (t) => 0.1 * Math.exp(-t * 7) * square(1400 * Math.exp(-t * 5) + 120, t)); // beam zap
  add(finale - 1.5, 1.5, (t) => 0.14 * (t / 1.5) ** 2 * noise()); // riser
  [0, 0.125, 0.25, 0.375].forEach((d, i) => add(victory + d, 0.5, (t) => 0.12 * Math.exp(-t * 4) * square(hz([72, 76, 79, 84][i]), t)));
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

const PANEL_Y = 300; // game panel: 1080x1350 at y 300 (clear of the TikTok header and most of its footer)
function filterFor(s) {
  const bg = (dim) => `crop=530:942:1000:134,scale=108:192,gblur=sigma=5,scale=1080:1920,eq=brightness=${dim}:saturation=1.1`;
  const caps = `setpts=PTS+${s.at}/TB,ass=caps.ass,setpts=PTS-${s.at}/TB,format=yuv420p`;
  if (s.kind === 'end') return `[0:v]fps=60,${bg(-0.32)},fade=t=in:st=0:d=0.15:color=white,${caps}[v]`;
  const cut = { play: 'crop=600:750:970:225', victory: 'crop=600:750:970:225', ui: 'crop=836:940:857:134' }[s.kind];
  const zoom = s.kind === 'ui' ? "scale=1080:-2" : "scale=w='2*trunc(540*(1+0.10*exp(-t*7)))':h='2*trunc(675*(1+0.10*exp(-t*7)))':eval=frame:flags=bicubic";
  return `[0:v]fps=60,split[a][b];[a]${bg(-0.22)}[bg];[b]${cut},${zoom}[fg];[bg][fg]overlay=x=(W-w)/2:y=${PANEL_Y}+(1350-h)/2:eval=frame,fade=t=in:st=0:d=0.1:color=white,${caps}[v]`;
}

mkdirSync(WORK, { recursive: true });
writeCaptions();
writeMusic();
const todo = TIMELINE.map((s, i) => ({ s, i })).filter(({ i }) => !ONLY?.length || ONLY.includes(i));
const next = async () => {
  for (let x = todo.shift(); x; x = todo.shift()) {
    await run(['-threads', '2', '-ss', String(x.s.start), '-t', String(x.s.dur), '-i', join(SRC, FILES[x.s.file]), '-filter_complex_threads', '2', '-filter_complex', filterFor(x.s), '-map', '[v]', '-an',
      '-frames:v', String(Math.round(x.s.dur * 60)), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2', '-r', '60', '-video_track_timescale', '15360', `seg${String(x.i).padStart(2, '0')}.mp4`]);
    console.log(`segment ${x.i} ok`);
  }
};
await Promise.all(Array.from({ length: JOBS }, next));
writeFileSync(join(WORK, 'list.txt'), TIMELINE.map((_, i) => `file 'seg${String(i).padStart(2, '0')}.mp4'`).join('\n'));
await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'music.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(TOTAL), '../rift-clash-highlight.mp4']);
console.log(`done: ${TOTAL}s -> ${join(OUT, 'rift-clash-highlight.mp4')}`);
