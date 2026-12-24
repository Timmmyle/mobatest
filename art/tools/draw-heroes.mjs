/*
 * Draws the cut-out parts of Kage, Pyra and Elara (see art/PROMPTS.md for the layout) from pixel maps.
 *   node art/tools/draw-heroes.mjs [hero...]
 * Writes art/<hero>/*.png and copies the game files to client/public/heroes/<hero>/parts/.
 * One character = one pixel, '.' = transparent. Edit a map, run again.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// ── tiny canvas + PNG writer ──

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
};

class Art {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = Array.from({ length: h }, () => Array(w).fill('.'));
  }
  /** Copies a pixel map. `clip`: only over painted, non-outline pixels. */
  stamp(rows, x0, y0, clip = false) {
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      const line = this.px[y0 + y];
      if (ch === '.' || !line || x0 + x < 0 || x0 + x >= this.w) return;
      if (clip && (line[x0 + x] === '.' || line[x0 + x] === 'o')) return;
      line[x0 + x] = ch;
    }));
    return this;
  }
  rgba(pal, scale = 1) {
    const buf = Buffer.alloc(this.w * this.h * scale * scale * 4);
    for (let y = 0; y < this.h * scale; y++) for (let x = 0; x < this.w * scale; x++) {
      const ch = this.px[Math.floor(y / scale)][Math.floor(x / scale)];
      if (ch === '.') continue;
      const hex = pal[ch];
      if (!hex) throw new Error(`no colour '${ch}'`);
      const i = (y * this.w * scale + x) * 4;
      buf.writeUInt32BE(((parseInt(hex, 16) << 8) | 0xff) >>> 0, i);
    }
    return buf;
  }
  save(file, pal, scale = 1) {
    const w = this.w * scale;
    const h = this.h * scale;
    const rgba = this.rgba(pal, scale);
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(h, 4);
    head.set([8, 6, 0, 0, 0], 8);
    writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  }
}
const full = () => new Art(64, 64);
const crop = (rows) => new Art(Math.max(...rows.map((r) => r.length)), rows.length).stamp(rows, 0, 0);

// ── Kage ──

function kage() {
  const pal = {
    o: '120C1C', d: '2E1F47', m: '473066', l: '6A4C93', G: '0E5A4C', g: '16A085', h: '5FD9BC',
    s: 'E3B892', S: 'B98560', 1: '4B5563', 2: '9CA3AF', 3: 'E5E7EB',
  };
  const hood = [
    '....ooooo....',
    '..oollllmoo..',
    '.ollllmmmmdo.',
    '.ollmmmmmmdo.',
    'ollmmmmmmmddo',
    'olmmmmmmmmddo',
    'olmmmmmmmmddo',
    'olmmmmmmmmddo',
    'odmmmmmmmmddo',
    'odmmmmmmmmddo',
    '.odmmmmmmddo.',
    '..oddmmdddo..',
    '...ooooooo...',
  ];
  const face = [
    '.22332221.',
    '.12222211.',
    '.ssssssSS.',
    '.oossssoo.',
    '.hgsssshg.',
    '.dddddddd.',
  ];
  const headFront = full().stamp(hood, 26, 27).stamp(face, 27, 32, true).stamp(['3'], 32, 32, true);
  const faceDiag = [
    '22332221',
    '12222211',
    'ssssssSS',
    'oosssooS',
    'hgssshgS',
    'dddddddd',
  ];
  const headFrontDiag = full().stamp(hood, 26, 27).stamp(faceDiag, 30, 32, true);
  const headBack = full().stamp(hood, 26, 27).stamp(['11111111111'], 27, 33, true)
    .stamp(['.22.', '1..1', '1..1'], 30, 33, true);
  const headBackDiag = full().stamp(hood, 26, 27).stamp(['111111111112'], 27, 33, true)
    .stamp(['.22.', '1..1', '1..1'], 28, 33, true);
  const headSide = full().stamp([
    '....oooooo...',
    '..oollllmmo..',
    '.olllmmmmmdo.',
    '.ollmmmmmmdo.',
    'olmmmmmmmmmdo',
    'olmmmmm22332o',
    'ommm1111221o.',
    'odmmmddsssso.',
    'odmmmddsooso.',
    'odmmmddsghsSo',
    '.odmmmmmmmdo.',
    '..oddmmmddo..',
    '...ooooooo...',
  ], 26, 27).stamp(['oo..', '1o1o', '.o1o', '..oo'], 22, 33);

  const torso = [
    '...oooooooo...',
    '..ommmmmmmdo..',
    '.ollmmmmmmddo.',
    '.ollmmmmmmddo.',
    'ollmmmmmmmmddo',
    'ollmmmmmmmmddo',
    'olmmmmmmmmmddo',
    '.olmmmmmmmddo.',
    '.olmmmmmmmddo.',
    '.olmmmmmmmddo.',
    '.ohgggggggGGo.',
    '.oggggggggGGo.',
    '.olmmmmmmmddo.',
    '.olmmmdmmmddo.',
    '.oddddoddddo..',
    '..ooooooooo...',
  ];
  const scarf = [
    '...oooooooo...',
    '..oghhggggGo..',
    '.ohhgggggggGo.',
    '.oggggggGGGGo.',
    '..ooGGGGGGoo..',
  ];
  const straps = [
    'd.......d',
    '.d.....d.',
    '..d...d..',
    '...d.d...',
    '....d....',
    '...d.d...',
  ];
  const knot = ['.hg.', 'oGgo', 'og.g', '.G.G'];
  const tails = [
    'ohgoogGo.',
    'ohgoogGo.',
    'ohgoogGo.',
    'ohgoogGo.',
    '.ohgogGo.',
    '.ohgogGGo',
    '.oggogGGo',
    '.oggo.ogo',
    '..ogo.oGo',
    '..oo...o.',
  ];
  const base = () => full().stamp(torso, 25, 38);
  const body = {
    front: base().stamp(straps, 27, 42, true).stamp(scarf, 25, 38).stamp(knot, 27, 48),
    front_diag: base().stamp(straps, 29, 42, true).stamp(scarf, 25, 38).stamp(knot, 30, 48),
    back: base().stamp(scarf, 25, 38).stamp(tails, 28, 41),
    back_diag: base().stamp(scarf, 25, 38).stamp(tails, 26, 41),
    side: full().stamp([
      '..oooooo..',
      '.ommmmmdo.',
      'ollmmmmddo',
      'ollmmmmddo',
      'ollmmmmddo',
      'olmmmmmddo',
      '.olmmmmdo.',
      '.olmmmmdo.',
      '.olmmmddo.',
      '.olmmmddo.',
      '.ohggggGo.',
      '.ogggggGo.',
      '.olmmmddo.',
      '.olmmmddo.',
      '.oddddddo.',
      '..oooooo..',
    ], 27, 38).stamp([
      '......oooooo..',
      '....oohhgggGo.',
      '..ohhhgggggGGo',
      'oohggGggggGGGo',
      'ohgGoooGGGGoo.',
      'ogGoo.oooooo..',
      'oGo...........',
      '.o............',
    ], 23, 38),
  };
  return {
    pal,
    heads: { front: headFront, back: headBack, side: headSide, front_diag: headFrontDiag, back_diag: headBackDiag },
    bodies: body,
    arm: ['.ooo.', 'ollmo', 'olmdo', 'olmdo', 'olmdo', 'o232o', 'o121o', 'o232o', 'o121o', 'odmdo', 'osSSo', '.ooo.'],
    foot: ['olmmdo', 'olmmdo', 'olmddo', 'o2321o', 'o1212o', 'o2321o', 'olmmdo', 'odmodo', 'oooooo'],
    weapon: full().stamp([
      '........oo...........',
      '.ooooooo2ooooooooo...',
      'odldldldo13333333332o',
      'odmdmdmdo122222222oo.',
      '.ooooooo2oooooooo....',
      '........oo...........',
    ], 28, 30),
    extra: {
      dart: [
        '......o......',
        '.....o3o.....',
        '.....o3o.....',
        '.....o32o....',
        '....o332o....',
        '.oooo3l33ooo.',
        'o3333lml2221o',
        '.ooo33l2oooo.',
        '....o222o....',
        '....o22o.....',
        '.....o2o.....',
        '.....o1o.....',
        '......o......',
      ],
    },
    shoulders: { front: [24, 39], back: [24, 39], side: [31, 33], front_diag: [25, 38], back_diag: [25, 38] },
    shoulderY: 42,
  };
}

// ── Pyra ──

function pyra() {
  const pal = {
    o: '24100E', a: '4A1518', b: '7A2320', c: 'A8371F', e: 'E8641B', f: 'FF9A2E', y: 'FFD35A', w: 'FFF3B8',
    s: 'F2C29B', S: 'C98A63', t: '4B2E1E', T: '7B4F2E', G: 'D9A21B',
  };
  const flame = [
    '.........o.......',
    '........oyo......',
    '...o...oyyo..o...',
    '..oyo.oyyfo.oyo..',
    '..oyyooyffooyfo..',
    '...oyfyfffyyffo..',
    '.o.offfffffffeo..',
    'oyoffyfffffffeoo.',
    'oyffyfffffffefeyo',
    '.offffffffefeeeo.',
  ];
  const hairFront = [
    '.offfffeffefeeeo.',
    '.offfeefeefeeeco.',
    '.offeeeeeeeeeeco.',
    '.ofeesesseseeeco.',
    '.ofeessssssseeco.',
    '.oeessssssssSeco.',
    '.oeessssssssSeco.',
    '.oeessssssssSeco.',
    '..oeessssssSSeo..',
    '..oecessssSSceo..',
    '...ooossSSSooo...',
    '.....ooooooo.....',
  ];
  const eyes = [
    'oo...oo',
    'oG...oG',
    '.......',
    '.......',
    '...tt..',
  ];
  const head = (face) => {
    const a = full().stamp(flame, 24, 18).stamp(hairFront, 24, 28);
    return face === null ? a : a.stamp(eyes, face, 33, true);
  };
  const hairBack = [
    '.offfffeffefeeeo.',
    '.offfeffefeeeeco.',
    '.offeffeefeeeeco.',
    '.offeefeeefeeeco.',
    '.ofefeefeeceeeco.',
    '.ofeefeeceeceeco.',
    '.oeefeeceeeceeco.',
    '.oeeceeceeceecco.',
    '..oeeceeceecceo..',
    '..oecceecceccco..',
    '...oocceccccoo...',
    '.....ooooooo.....',
  ];
  const robe = [
    '......oooooo......',
    '....oobbbbbaoo....',
    '..oocbbbbbbbaaoo..',
    '..ocbbbbbbbbbaao..',
    '..ocbbbbbbbbbaao..',
    '..ocbbbbbbbbbaao..',
    '...ocbbbbbbbaao...',
    '...ocbbbbbbbaao...',
    '...ocbbbbbbbaao...',
    '...oeffeeeeeeco...',
    '...ocbbbbbbbaao...',
    '..ocbbbbbbbbbaao..',
    '..ocbbbabbbabaao..',
    '.ocbbbbabbbabbaao.',
    '.ocbbbabbbbabbaao.',
    '.offfeeeeeeeeecco.',
    '..oooooooooooooo..',
  ];
  const collar = [
    '.feffffe.',
    'fffeeeffe',
    'ffe...eec',
    '.fee.eec.',
    '..eGyGc..',
    '...yyG...',
    '....G....',
  ];
  const trim = ['yG', 'ec', 'ec', 'ec', 'ec', 'ec'];
  const base = () => full().stamp(robe, 23, 38);
  const bodies = {
    front: base().stamp(collar, 28, 39, true).stamp(trim, 32, 47, true),
    front_diag: base().stamp(collar, 30, 39, true).stamp(trim, 34, 47, true),
    back: base().stamp(['.fffffee.', 'ffeeeeeec', '.eeeeeec.', '...ccc...'], 28, 39, true),
    back_diag: base().stamp(['.fffffee.', 'ffeeeeeec', '.eeeeeec.', '...ccc...'], 26, 39, true).stamp(['b', 'a', 'a', 'a', 'a', 'a', 'a'], 30, 48, true),
    side: full().stamp([
      '....oooooo....',
      '...offffeco...',
      '..offeeeffco..',
      '..ocbbbbfeao..',
      '..ocbbbbGyao..',
      '..ocbbbbbaao..',
      '..ocbbbbbaao..',
      '...ocbbbbao...',
      '...ocbbbbao...',
      '...oeffeeco...',
      '...ocbbbbao...',
      '..ocbbbbbbao..',
      '..ocbbabbbao..',
      '.ocbbbabbbaao.',
      '.ocbbabbbbaao.',
      '.offfeeeeecco.',
      '..oooooooooo..',
    ], 25, 38),
  };
  const headSide = full().stamp([
    '...o.............',
    '..oyo....o.......',
    '..oyyo..oyo......',
    '...oyyooyyo..o...',
    'o..ofyfyyfoooyo..',
    'yo.offffffyyyfo..',
    'oyooffyffffffeo..',
    'oyffffffffffeeo..',
    '.offfyfffffeeeo..',
    '..offfffeffefeeo.',
    '..offffeffeefeeo.',
    '.offfeffeefeeeco.',
    'oyffeffeeeesesSo.',
    'offefeefeessssso.',
    '.ofeefeeeesssoso.',
    '..oeefeeesssGosSo',
    '..oeeceefssssssSo',
    '..oeeceeesssstto.',
    '...oecceesssSSo..',
    '...oeccceesSSo...',
    '....oocccooooo...',
    '......oooo.......',
  ], 23, 18);
  return {
    pal,
    heads: { front: head(29), back: full().stamp(flame, 24, 18).stamp(hairBack, 24, 28), side: headSide, front_diag: head(31), back_diag: full().stamp(flame, 24, 18).stamp(hairBack, 24, 28) },
    bodies,
    arm: ['..ooo.', '.ocbbo', '.ocbbo', '.ocbbo', 'ocbbao', 'ocbbao', 'ocbbao', 'offeeo', '.oooo.', '.ossSo', '.osSSo', '..ooo.'],
    foot: ['oaabo.', 'oaaao.', 'oaaao.', 'oaaao.', 'oTTto.', 'oTTTo.', 'oTTTto', 'oTtTTo', 'oooooo'],
    weapon: full().stamp([
      '......................ooo...',
      '....................ooGGGoo.',
      '...................oGGoooyGo',
      '.oooooooooooooooooooGoeffooo',
      'oTTtTTTTtTTTTtTTTTTGoefywfo.',
      'ottttttttttttttttttGoeefyeo.',
      '.oooooooooooooooooooGoeeeooo',
      '...................oGGooeGGo',
      '....................ooGGGoo.',
      '......................ooo...',
    ], 20, 27),
    extra: {
      flame1: [
        '......c.......',
        '......cc......',
        '..c...cec.....',
        '..c..ceec.....',
        '.cec.ceeec..c.',
        '.cec.cefec..c.',
        '.ceccceffec.cc',
        'ceeccefffeecec',
        'ceeeceffyfecec',
        'cefeeefyyffeec',
        'cefffffyyffeec',
        'ceffyffyyyffec',
        'ceffyyfywyffec',
        'cefyyyyywyyfec',
        'cefyywyywwyfec',
        '.efyywwwwwyfe.',
        '.cefywwwwyyfc.',
        '..ceffyyyffc..',
        '...cceeeecc...',
      ],
      flame2: [
        '.........c....',
        '....c....c....',
        '....cc..cec...',
        '...cec..cec...',
        '...ceec.ceec..',
        '.c.ceec.cefec.',
        '.c.ceffceffec.',
        'ceccefffefffec',
        'ceccefyffyffec',
        'ceeeffyyfyyfec',
        'cefeffyyfyyfec',
        'ceffefyyyyyffc',
        'cefyffywyyyfec',
        'cefyyyywwyyfec',
        'cefyywywwwyfec',
        '.efyywwwwwyfe.',
        '.cefywwwwyyfc.',
        '..ceffyyyffc..',
        '...cceeeecc...',
      ],
    },
    shoulders: { front: [24, 41], back: [24, 41], side: [32, 34], front_diag: [25, 40], back_diag: [25, 40] },
    shoulderY: 41,
  };
}

// ── Elara ──

function elara() {
  const pal = {
    o: '1A1F14', 1: '24502B', 2: '3B7D3F', 3: '74B04F', 4: 'B9DB7C', t: '4A2F1D', T: '7A5230', U: 'AD7F4C',
    s: 'F3CFA8', S: 'CF9A70', h: 'B8923E', H: 'E9CF7A', W: 'FFF4C4', g: 'D5DBE0', r: '9C9578',
  };
  const skull = [
    '.......ooooooo.......',
    '.....ooWWHHHhhoo.....',
    '....oWWWHHHHHhhho....',
    '....oWWHHHHHHHhho....',
    '...oWWHHHHHHHHhhho...',
  ];
  const ears = [
    'oo.................oo',
    'oso...............oso',
    '.oso.............oSo.',
    '..oo.............oo..',
  ];
  const band = ['342332433233421'];
  const faceRows = [
    '...oHHHHHHHHHHhhho...',
    '...oHHHsssssHHHhho...',
    '...oHHsssssssSHhho...',
    '...oHHsssssssSShho...',
    '...oHHsssssssSShho...',
    '...oHHsssssssSShho...',
    '...oHhosssssSSohho...',
    '....oohooooooohoo....',
  ];
  const eyes = ['oo...oo', '12...12', '.......', '..SS...'];
  const front = (dx) => full().stamp(ears, 22, 31).stamp(skull, 22, 26).stamp(faceRows, 22, 31)
    .stamp(band, 25, 31, true).stamp(eyes, 28 + dx, 34, true);
  const backRows = [
    '...oHHHHHHHHHHhhho...',
    '...oWHHHHHHHHhhhho...',
    '...oHWHHHhHHHhhhho...',
    '...oHHHHHhHHhHhhho...',
    '...oHhHHhHHhHhhhho...',
    '...oHHhHhHhhHhhho....',
    '....ohHhHhHhhhho.....',
    '.....oohHHhhooo......',
  ];
  const braid = ['oWHhho', 'oHhHho', '.oWHho', '.oHhho', '.ohWHo', '.oHHho', '.oWhho', '.o343o', '.oHho.', '..oo..'];
  const back = (dx) => full().stamp(ears, 22, 31).stamp(skull, 22, 26).stamp(backRows, 22, 31)
    .stamp(band, 25, 31, true).stamp(braid, 29 + dx, 38);
  const side = full().stamp([
    '....oooooo......',
    '..ooWWHHHhoo....',
    '.oWWHHHHHHhho...',
    '.oWHHHHHHHHhho..',
    'oWHHHHHHHHHhho..',
    'oH3423324332421o',
    'oHHHHHHHhhssSo..',
    'oHHHHHHHhsssso..',
    'oHHHHHHhssooSso.',
    'oHhHHHHhsss12sSo',
    '.oHhHHHhsssssso.',
    '.ohHhHhhssSSso..',
    '..ohhhhhosSSo...',
    '...oooooooooo...',
  ], 25, 26).stamp(['ss.....', 'osss...', '.osssS.', '..osSS.', '...oo..'], 25, 32)
    .stamp(['oWHho', 'oHhho', 'oWHho', '.oHho', '.o34o', '.oHo.', '..o..'], 23, 38);

  const tunic = [
    '.....oooooo.....',
    '...oo3ssss2oo...',
    '..o3332222221o..',
    '..o3322222221o..',
    '..o3222222211o..',
    '..o3222222211o..',
    '...o32222211o...',
    '...o32222211o...',
    '...o32222211o...',
    '...oUTTTTTTto...',
    '...o32222211o...',
    '..o3322222211o..',
    '..o3222222211o..',
    '..o3221221211o..',
    '..o1ooo1oo11oo..',
    '...o...o..oo....',
  ];
  const guard = ['.4....4.', 'UU4224Tt', 'UUTTTTTt', 'UTTTTTTt', 'UTTUTTtt', '.TTTTtt.', '..Tttt..'];
  const quiver = [
    '.........g..g.',
    '........ogoogo',
    '........oggogo',
    '........ogogoo',
    '.......oUUTTo.',
    '......oUTTto..',
    '......oUTTto..',
    '.....oUTTto...',
    '.....oUTTto...',
    '....oUTTto....',
    '....oHhhto....',
    '...oUTTto.....',
    '...oTTto......',
    '....ooo.......',
  ];
  const cape = [
    '..........',
    '3333222221',
    '3323222121',
    '3232221211',
    '.32322121.',
    '.32232121.',
    '..232211..',
    '..222211..',
    '...2211...',
    '....11....',
  ];
  const base = () => full().stamp(tunic, 24, 38);
  const bodies = {
    front: base().stamp(guard, 28, 40, true).stamp(['HH'], 31, 47, true),
    front_diag: base().stamp(guard, 30, 40, true).stamp(['HH'], 33, 47, true),
    back: base().stamp(cape, 27, 39, true).stamp(quiver, 28, 34),
    back_diag: base().stamp(cape, 26, 39, true).stamp(quiver, 25, 34),
    side: full().stamp([
      '...oooooo...',
      '..o3sss21o..',
      '.o33222221o.',
      '.o322UTTt1o.',
      '.o32UTTTtto.',
      '.o32UTTTtto.',
      '..o3UTTTto..',
      '..o32TTt1o..',
      '..o322221o..',
      '..oUTTTHto..',
      '..o322221o..',
      '.o32222211o.',
      '.o32222211o.',
      '.o32122121o.',
      '..o1oo1oo1o.',
      '...o..o..o..',
    ], 26, 38).stamp(['..ogo..', '.ogogo.', '.oggoo.', '.oUTto.', '.oUTto.', 'oUTto..', 'oUTto..', 'oHhto..', 'oUTto..', 'oUTo...', '.oo....'], 23, 35),
  };
  /** Bow: string on the left, belly to the right, grip at (32, 32). */
  const limb = [
    '..oooo...',
    '.oUHHo...',
    '..oooUo..',
    '....oUo..',
    '....oUUo.',
    '.....oUo.',
    '.....oUTo',
    '.....oUTo',
    '.....oUTo',
    '.....oHho',
    '.....otto',
  ];
  const bow = [...limb, '.....otto', ...[...limb].reverse()];
  /** `pull`: how far the middle of the string is drawn back. */
  const bowArt = (pull) => {
    const art = full();
    for (let r = 2; r <= 20; r++) art.stamp(['r'], 27 - Math.round(pull * (1 - Math.abs(r - 11) / 9)), 21 + r);
    return art.stamp(bow, 26, 21);
  };
  return {
    pal,
    heads: { front: front(0), back: back(0), side, front_diag: front(2), back_diag: back(-2) },
    bodies,
    arm: ['.ooo.', 'o332o', 'o321o', 'ossSo', 'ossSo', 'oUUto', 'oUTto', 'oHhto', 'oUTto', 'ossSo', 'osSSo', '.ooo.'],
    foot: ['oTTto.', 'oTTto.', 'oUUTto', 'oUTTto', 'oUTTo.', 'oUTTo.', 'oUTTTo', 'oTTTTo', 'oooooo'],
    weapon: bowArt(0),
    more: { weapon_drawn: bowArt(6) },
    extra: { arrow: ['oogo..........oo..', '.oggooooooooooggo.', 'oUUUUUUUUUUUUogggo', '.oggoooooooooggo..', 'oogo..........oo..'] },
    shoulders: { front: [25, 39], back: [25, 39], side: [31, 33], front_diag: [26, 38], back_diag: [26, 38] },
    shoulderY: 41,
  };
}

// ── output ──

const VIEWS = ['front', 'back', 'side', 'front_diag', 'back_diag'];
const HEROES = { kage, pyra, elara };
const wanted = process.argv.slice(2);
for (const [id, draw] of Object.entries(HEROES)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const h = draw();
  const dir = join(ROOT, 'art', id);
  const game = join(ROOT, 'client', 'public', 'heroes', id, 'parts');
  mkdirSync(dir, { recursive: true });
  mkdirSync(game, { recursive: true });
  const files = {};
  for (const v of VIEWS) {
    files[`head_${v}`] = h.heads[v];
    files[`body_${v}`] = h.bodies[v];
  }
  files.arm = crop(h.arm);
  files.foot = crop(h.foot);
  files.weapon = h.weapon;
  Object.assign(files, h.more);
  for (const [name, rows] of Object.entries(h.extra)) files[name] = crop(rows);
  for (const [name, art] of Object.entries(files)) {
    art.save(join(dir, `${name}.png`), h.pal);
    copyFileSync(join(dir, `${name}.png`), join(game, `${name}.png`));
  }
  const joints = {};
  for (const v of VIEWS) {
    const soles = v === 'side' ? [[30, 60], [34, 60]] : [[28, 60], [36, 60]];
    joints[v] = { shoulders: h.shoulders[v].map((x) => [x, h.shoulderY]), soles };
  }
  writeFileSync(join(dir, 'joints.json'), `${JSON.stringify(joints, null, 1)}\n`);

  // preview: the five views side by side, then weapon and extras
  const sheet = new Art(48 * 7, 56);
  const put = (art, x, y) => sheet.stamp(art.px.map((r) => r.join('')), x, y);
  VIEWS.forEach((v, i) => {
    const x = i * 48 - 8;
    const j = joints[v];
    const arm = (n) => put(files.arm, x + j.shoulders[n][0] - Math.floor(files.arm.w / 2), h.shoulderY - 8);
    const backView = v.startsWith('back');
    if (v === 'side') arm(0);
    else if (backView) { arm(0); arm(1); }
    for (const [sx] of j.soles) put(files.foot, x + sx - 3, 60 - 8 - 8);
    put(files[`body_${v}`], x, -8);
    if (v === 'side') arm(1);
    else if (!backView) { arm(0); arm(1); }
    put(files[`head_${v}`], x, -8);
  });
  put(files.weapon, 48 * 5 - 8, -4);
  let ex = 48 * 6;
  for (const name of Object.keys(h.extra)) { put(files[name], ex, 20); ex += 24; }
  sheet.save(join(dir, 'preview.png'), h.pal, 6);
  console.log(`${id}: ${Object.keys(files).length} files`);
}
