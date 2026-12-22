// Hudební jádro: parsování akordů (české H/B i mezinárodní), transpozice, formátování.
// Žádné závislosti na prohlížeči – běží i v Node (testy).

export const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

const mod12 = (n) => ((n % 12) + 12) % 12;

/** Převede jméno tónu na půltón 0–11. notation: 'cz' (B = Bb, H = B) nebo 'int' (B = B). */
export function parseNote(str, notation = 'cz') {
  const m = /^([A-H])([#b♯♭]?)$/.exec(str);
  if (!m) return null;
  let [, letter, acc] = m;
  let pc;
  if (letter === 'H') pc = 11;
  else if (letter === 'B') {
    // „Bb" = B s béčkem v obou zápisech; samotné „B" záleží na zápisu
    if (acc === 'b' || acc === '♭') return 10;
    pc = notation === 'cz' ? 10 : 11;
    if (acc === '#' || acc === '♯') pc += 1;
    return mod12(pc);
  } else pc = LETTER[letter];
  if (acc === '#' || acc === '♯') pc += 1;
  else if (acc === 'b' || acc === '♭') pc -= 1;
  return mod12(pc);
}

/** Jméno tónu pro zobrazení. */
export function noteName(pc, flats, notation = 'cz') {
  pc = mod12(pc);
  if (notation === 'cz') {
    if (pc === 11) return 'H';
    if (pc === 10) return flats ? 'B' : 'B'; // v češtině je B = Bb (A# se píše také B)
  }
  return (flats ? FLAT : SHARP)[pc];
}

const TOKEN = new RegExp(
  '^(' +
    [
      'maj', 'ma(?=\\d)', 'M(?=\\d)', 'min', 'mi', 'm(?!aj)', '-', 'dim', 'aug',
      'sus2', 'sus4', 'sus', 'add(?:2|4|9|11|13)', 'no3', 'no5', 'omit3', 'omit5',
      'b5', '#5', 'b9', '#9', '#11', 'b13', '69', '13', '11', '9', '7', '6', '5', '4', '2',
    ].join('|') +
    ')'
);

/**
 * Rozebere příponu akordu (např. "m7", "maj9", "sus4", "7b9").
 * Vrací { intervals: [...], required: [...], third, label } nebo null, když příponě nerozumí.
 */
export function parseQuality(raw) {
  let s = raw.replace(/[()\s]/g, '');
  s = s.replace(/6\/9/g, '69').replace(/Δ/g, 'maj').replace(/°/g, 'dim').replace(/ø/g, 'm7b5').replace(/\+/g, 'aug').replace(/[−–]/g, '-');
  let third = 4;
  let fifth = 7;
  let seventh = null;
  let isMaj = false;
  let isDim = false;
  let sixth = false;
  let noFifth = false;
  let has5 = false;
  let fifthAltered = false;
  let top = null; // 9, 11, 13
  const adds = new Set();
  const required = new Set();
  let rest = s;
  let guard = 0;
  while (rest.length && guard++ < 20) {
    const m = TOKEN.exec(rest);
    if (!m) return null;
    const tok = m[1];
    rest = rest.slice(tok.length);
    if (tok === 'maj' || tok === 'ma' || tok === 'M') isMaj = true;
    else if (tok === 'min' || tok === 'mi' || tok === 'm' || tok === '-') third = 3;
    else if (tok === 'dim') { third = 3; fifth = 6; isDim = true; fifthAltered = true; }
    else if (tok === 'aug') { fifth = 8; fifthAltered = true; }
    else if (tok === 'sus2') third = 2;
    else if (tok === 'sus4' || tok === 'sus') third = 5;
    else if (tok.startsWith('add')) {
      const n = Number(tok.slice(3));
      adds.add(n === 2 || n === 9 ? 2 : n === 4 || n === 11 ? 5 : 9);
    } else if (tok === 'no3') third = null;
    else if (tok === 'no5' || tok === 'omit5') noFifth = true;
    else if (tok === 'omit3') third = null;
    else if (tok === 'b5') { fifth = 6; fifthAltered = true; }
    else if (tok === '#5') { fifth = 8; fifthAltered = true; }
    else if (tok === 'b9') { adds.add(1); }
    else if (tok === '#9') { adds.add(3); }
    else if (tok === '#11') { adds.add(6); }
    else if (tok === 'b13') { adds.add(8); }
    else if (tok === '69') { sixth = true; adds.add(2); }
    else if (tok === '6') sixth = true;
    else if (tok === '5') { third = null; has5 = true; }
    else if (tok === '4') adds.add(5);
    else if (tok === '2') adds.add(2);
    else if (tok === '7' || tok === '9' || tok === '11' || tok === '13') {
      seventh = isMaj ? 11 : isDim && tok === '7' ? 9 : 10;
      if (tok === '9') { top = 2; }
      if (tok === '11') { top = 5; }
      if (tok === '13') { top = 9; }
    }
  }
  const power = has5 && third === null;
  const iv = new Set([0]);
  if (third !== null) iv.add(third);
  if (!noFifth) iv.add(fifth);
  if (seventh !== null) iv.add(seventh);
  if (sixth) iv.add(9);
  for (const a of adds) iv.add(a);
  if (top !== null) {
    iv.add(top);
    if (top === 5 || top === 9) { /* 11./13. akord obvykle zahrnuje i 9., ale není povinná */ }
  }
  // povinné tóny: vše kromě kvinty (pokud není pozměněná)
  required.add(0);
  if (third !== null) required.add(third);
  if (seventh !== null) required.add(seventh);
  if (sixth) required.add(9);
  for (const a of adds) required.add(a);
  if (top !== null) required.add(top);
  if (top === 5 && third !== null) required.delete(third); // 11 – tercie nepovinná
  if (fifthAltered && !noFifth) required.add(fifth);
  const minor = third === 3;
  return {
    intervals: [...iv].sort((a, b) => a - b),
    required: [...required],
    third,
    seventh,
    minor,
    dim: isDim,
    power,
  };
}

/** Rozebere jeden akord, např. "F#m7/C#". Vrací { root, suffix, bass, quality } nebo null. */
export function parseChord(token, notation = 'cz') {
  const m = /^([A-H][#b♯♭]?)([^/]*)(?:\/([A-H][#b♯♭]?))?$/.exec(token);
  if (!m) return null;
  let rootStr = m[1];
  let suffix = m[2];
  // „Bb", „Ab"… vs. přípona začínající „b": u neznámé kombinace zkusíme obě varianty
  let root = parseNote(rootStr, notation);
  let quality = parseQuality(suffix);
  if (quality === null && rootStr.length === 2 && /[b]/.test(rootStr[1])) {
    // např. „Cb5" / „Ab9"? Zkusíme root bez akcidence a příponu s „b"
    const alt = parseQuality(rootStr[1] + suffix);
    if (alt) {
      root = parseNote(rootStr[0], notation);
      quality = alt;
      suffix = rootStr[1] + suffix;
      rootStr = rootStr[0];
    }
  }
  if (root === null || quality === null) return null;
  let bass = null;
  if (m[3]) {
    bass = parseNote(m[3], notation);
    if (bass === null) return null;
  }
  return { root, suffix, bass, quality, src: token };
}

export function transposeChord(ch, n) {
  return { ...ch, root: mod12(ch.root + n), bass: ch.bass === null ? null : mod12(ch.bass + n), src: undefined };
}

/** Podle tóniny rozhodne, zda psát béčka (true) nebo křížky (false). */
export function preferFlats(keyRoot, minor) {
  keyRoot = mod12(keyRoot);
  return minor ? [2, 7, 0, 5, 10, 3].includes(keyRoot) : [5, 10, 3, 8, 1].includes(keyRoot);
}

export function formatChord(ch, { flats = false, notation = 'cz' } = {}) {
  let out = noteName(ch.root, flats, notation) + ch.suffix;
  if (ch.bass !== null && ch.bass !== undefined) out += '/' + noteName(ch.bass, flats, notation);
  return out;
}

// Stupně durové a mollové tóniny: [půltóny od tóniky, druh akordu]
const MAJOR_DEG = [[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [11, 'dim']];
const MINOR_DEG = [[0, 'min'], [2, 'dim'], [2, 'min'], [3, 'maj'], [5, 'min'], [7, 'min'], [7, 'maj'], [8, 'maj'], [10, 'maj'], [11, 'dim']];

function chordKind(ch) {
  const q = ch.quality;
  if (q.dim) return 'dim';
  if (q.third === 3) return 'min';
  if (q.third === 4) return 'maj';
  return 'any'; // power chord, sus
}

/**
 * Odhad tóniny: kolik akordů do tóniny harmonicky zapadá + bonus, když na tónice písnička začíná a končí.
 * Vrací { root, minor } nebo null.
 */
export function detectKey(chords) {
  const k = detectKeyScored(chords);
  return k ? { root: k.root, minor: k.minor } : null;
}

/** Totéž co detectKey, ale vrací i skóre ({ root, minor, score }), aby šlo porovnat dvě čtení téhož zápisu. */
export function detectKeyScored(chords) {
  const list = chords.filter(Boolean);
  if (!list.length) return null;
  const first = list[0];
  const last = list[list.length - 1];
  let best = null;
  for (const minor of [false, true]) {
    const degrees = minor ? MINOR_DEG : MAJOR_DEG;
    for (let root = 0; root < 12; root++) {
      let score = 0;
      for (const ch of list) {
        const kind = chordKind(ch);
        const fits = degrees.some(([off, k]) => mod12(root + off) === ch.root && (k === kind || kind === 'any'));
        score += fits ? 1 : -0.6;
      }
      const isTonic = (ch) => ch.root === root && (chordKind(ch) === (minor ? 'min' : 'maj') || chordKind(ch) === 'any');
      if (isTonic(first)) score += 2.5;
      if (isTonic(last)) score += 3;
      if (!best || score > best.score) best = { root, minor, score };
    }
  }
  return { root: best.root, minor: best.minor, score: best.score };
}

export function keyToString(key, notation = 'cz') {
  if (!key) return '';
  return noteName(key.root, preferFlats(key.root, key.minor), notation) + (key.minor ? 'm' : '');
}

export function parseKey(str, notation = 'cz') {
  if (!str) return null;
  const m = /^([A-H][#b♯♭]?)(m|mi|min|moll)?$/.exec(str.trim());
  if (!m) return null;
  const root = parseNote(m[1], notation);
  if (root === null) return null;
  return { root, minor: !!m[2] };
}

/**
 * Zjednoduší příponu akordu. level 1: zbaví se rozšíření (9, 11, 13, maj7, add, alterace, dim, aug),
 * ponechá 7 a m7. level 2: jen durové a mollové kvintakordy (a sus).
 * Basa (slash) se vždy odstraní.
 */
export function simplifyChord(ch, level = 1) {
  const q = ch.quality;
  let suffix = '';
  if (q.power) suffix = '5';
  else {
    const seven = level === 1 && q.seventh === 10 && !q.dim;
    if (q.third === 3) suffix = 'm' + (seven ? '7' : '');
    else if (q.third === 2) suffix = (seven ? '7' : '') + 'sus2';
    else if (q.third === 5) suffix = (seven ? '7' : '') + 'sus4';
    else suffix = seven ? '7' : '';
  }
  const parsed = parseQuality(suffix);
  return { root: ch.root, suffix, bass: null, quality: parsed, src: undefined };
}

export const mod = mod12;
