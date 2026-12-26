// Parser písničky: text s akordy nad řádky (i inline [Am]) -> model řádků; zobrazení akordů podle transpozice/kapa.
import { parseChord, parseKey, detectKey, detectKeyScored, transposeChord, formatChord, preferFlats, simplifyChord } from './music.js';

const FILLER = /^(?:[|:/\\\-–—.%*]+|x\d+|\d+x|N\.?C\.?|\|\|:?|:?\|\|)$/i;
const SECTION_WORDS = /^\s*(?:\d+\s*[.):]?\s*)?(sloka|refr[eé]n|ref|předehra|mezihra|dohra|intro|outro|verse|chorus|bridge|solo|předzpěv|přechod|coda|zpěv)\b\s*\d*\s*[:.]?\s*$/i;
const SECTION_SHORT = /^\s*(?:R|S|V|C|B)\d?\s*[:.]\s*$|^\s*\d+\s*[.:]\s*$/;

/** Rozebere token jako akord, toleruje závorky. Vrací { chord, pre, core, post } nebo null. */
export function asChord(tok, notation = 'cz') {
  const m = /^([(\[]*)(.*?)([)\],;]*)$/.exec(tok);
  if (!m || !m[2]) return null;
  const chord = parseChord(m[2], notation);
  return chord ? { chord, pre: m[1], core: m[2], post: m[3] } : null;
}

export function isSection(line, notation = 'cz') {
  if (SECTION_WORDS.test(line) || SECTION_SHORT.test(line)) return true;
  const m = /^\s*\[([^\]\n]+)\]\s*$/.exec(line);
  if (m && !parseChord(m[1].trim(), notation)) return true;
  return false;
}

export function cleanSection(line) {
  return line.trim().replace(/^\[(.*)\]$/, '$1').replace(/[:]\s*$/, '');
}

/** Řádek složený jen z akordů (a výplně jako | x2) -> pole tokenů, jinak null. */
export function chordTokens(line, notation = 'cz') {
  const toks = [...line.matchAll(/\S+/g)].map((m) => ({ tok: m[0], col: m.index }));
  if (!toks.length) return null;
  let chords = 0;
  const out = [];
  for (const t of toks) {
    const a = asChord(t.tok, notation);
    if (a) { chords++; out.push({ ...t, chord: a.chord, pre: a.pre, core: a.core, post: a.post }); }
    else if (FILLER.test(t.tok) || !/\p{L}/u.test(t.tok)) out.push({ ...t, chord: null }); // výplň, | x2, číslice, šum z OCR
    else return null;
  }
  return chords > 0 ? out : null;
}

/** Inline zápis: "Pod [Am]mostem [G]stál" */
function parseInline(line, notation) {
  if (!/\[[^\]]+\]/.test(line)) return null;
  let text = '';
  const chords = [];
  let last = 0;
  let found = 0;
  for (const m of line.matchAll(/\[([^\]]+)\]/g)) {
    const a = asChord(m[1].trim(), notation);
    if (!a) continue;
    text += line.slice(last, m.index);
    chords.push({ idx: text.length, tok: m[1].trim(), chord: a.chord, pre: '', core: m[1].trim(), post: '' });
    last = m.index + m[0].length;
    found++;
  }
  if (!found) return null;
  text += line.slice(last);
  if (!text.trim()) return { t: 'chords', chords: chords.map((c) => ({ ...c, col: 0 })) }; // řádek jen s akordy ([Am] [G] [F])
  return { t: 'lyric', text: text.trimEnd(), chords: chords.map((c) => ({ ...c, idx: Math.min(c.idx, text.trimEnd().length) })) };
}

export function parseSong(text, notation = 'cz') {
  const raw = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    if (!line.trim()) { out.push({ t: 'blank' }); continue; }
    if (isSection(line, notation)) { out.push({ t: 'section', text: cleanSection(line) }); continue; }
    const inline = parseInline(line, notation);
    if (inline) { out.push(inline); continue; }
    const toks = chordTokens(line, notation);
    if (toks) {
      const next = raw[i + 1];
      if (next !== undefined && next.trim() && !isSection(next, notation) && !chordTokens(next, notation) && !parseInline(next, notation)) {
        const lyric = next.trimEnd();
        out.push({
          t: 'lyric',
          text: lyric,
          chords: toks.map((c) => ({ ...c, idx: Math.min(c.col, lyric.length) })),
        });
        i++;
        continue;
      }
      out.push({ t: 'chords', chords: toks });
      continue;
    }
    out.push({ t: 'text', text: line.trimEnd() });
  }
  return out;
}

/** Zjistí zápis zdroje: 'cz' (je tam H), 'int' (je tam Bb apod.), nebo null (nejednoznačné). */
export function detectNotation(lines) {
  let hasH = false;
  let hasFlatB = false;
  let hasB = false;
  for (const l of lines) {
    const cs = l.t === 'lyric' || l.t === 'chords' ? l.chords : [];
    for (const c of cs) {
      if (!c.chord) continue;
      const core = c.core || c.tok;
      if (/^H/.test(core) || /\/H/.test(core)) hasH = true;
      if (/^Bb/.test(core) || /\/Bb/.test(core)) hasFlatB = true;
      if (/^B(?!b)/.test(core)) hasB = true;
    }
  }
  if (hasH) return 'cz';
  if (hasFlatB) return 'int';
  return hasB ? null : null;
}

/**
 * Zjistí zápis zdroje i tehdy, když je v písničce jen holé „B“ (bez H a bez Bb).
 * Zkusí obě čtení (B = Bb, nebo B = H) a vybere to, při kterém akordy lépe drží v jedné tónině.
 * Když rozdíl není jasný, vrátí fallback.
 */
export function guessNotation(text, fallback = 'cz') {
  const sure = detectNotation(parseSong(text, 'cz'));
  if (sure) return sure;
  const cz = parseSong(text, 'cz');
  const hasBareB = cz.some((l) => (l.t === 'lyric' || l.t === 'chords') && l.chords.some((c) => c.chord && /^B(?!b)/.test(c.core || c.tok)));
  if (!hasBareB) return fallback;
  const a = detectKeyScored(orderedChords(cz));
  const b = detectKeyScored(orderedChords(parseSong(text, 'int')));
  if (!a || !b) return fallback;
  if (b.score - a.score >= 1) return 'int'; // B = B dur (české H)
  if (a.score - b.score >= 1) return 'cz'; // B = Bb
  return fallback;
}

export function allChords(lines) {
  const counts = new Map();
  for (const l of lines) {
    const cs = l.t === 'lyric' || l.t === 'chords' ? l.chords : [];
    for (const c of cs) {
      if (!c.chord) continue;
      const k = c.core || c.tok;
      const e = counts.get(k) || { chord: c.chord, count: 0 };
      e.count++;
      counts.set(k, e);
    }
  }
  return [...counts.values()];
}

export function orderedChords(lines) {
  const list = [];
  for (const l of lines) {
    const cs = l.t === 'lyric' || l.t === 'chords' ? l.chords : [];
    for (const c of cs) if (c.chord) list.push(c.chord);
  }
  return list;
}

/** Původní tónina písničky (zadaná, nebo odhadnutá z akordů). */
export function songKey(lines, keyStr, notation) {
  return parseKey(keyStr, notation) || detectKey(orderedChords(lines));
}

/**
 * Připraví funkci pro zobrazení akordu.
 * view: { shift (půltónů, t − kapo), srcNotation, outNotation, key (původní tónina), simple (0|1|2) }
 */
export function makeChordFormatter(view) {
  const { shift = 0, srcNotation = 'cz', outNotation = 'cz', key = null, simple = 0 } = view;
  const outKey = key ? { root: (key.root + shift + 120) % 12, minor: key.minor } : null;
  const flats = outKey ? preferFlats(outKey.root, outKey.minor) : false;
  const bigSharps = !!outKey && (outKey.minor ? [8, 3, 10].includes(outKey.root) : [11, 6].includes(outKey.root));
  return (c) => {
    if (!c.chord) return c.tok;
    let ch = c.chord;
    if (simple) ch = simplifyChord(ch, simple);
    if (shift === 0 && !simple && srcNotation === outNotation) return c.tok;
    const moved = shift === 0 ? ch : transposeChord(ch, shift);
    // v křížkových tóninách se tón B/A# píše běžněji jako Bb (kromě tónin s mnoha křížky)
    const fl = flats || (moved.root === 10 && !bigSharps);
    return (c.pre || '') + formatChord(moved, { flats: fl, notation: outNotation }) + (c.post || '');
  };
}

/** Hádá název z prvního řádku (krátký řádek bez akordů). */
const DANGLING = new Set(['a', 'i', 'k', 'o', 's', 'u', 'v', 'z', 'na', 'do', 've', 'ze', 'se', 'si', 'že', 'by', 'to', 'co', 'jak', 'kde', 'když', 'než', 'ale', 'nebo', 'pro', 'za', 'od', 'po', 'při', 'před', 'nad', 'pod', 'mezi', 'můj', 'moje', 'tvůj', 'tvoje', 'náš', 'váš', 'ten', 'ta', 'tvé', 'mé']);

/**
 * Název písně z prvních slov textu, když ho píseň nemá (3 až 5 slov, zakončené tam, kde to dává smysl):
 * zastaví se u čárky, tečky apod., nenechá viset spojku nebo předložku na konci. Slova psaná velkými písmeny
 * na začátku řádku (typicky nadpis vytištěný přímo u not, "ROK ZA ROKEM, roky léta jdou") se vezmou celá.
 * Akordy, čísla slok a řádky jako "1. sloka" nebo "Refrén" se přeskočí.
 */
export function titleFromLyrics(text, { max = 5, min = 3 } = {}) {
  let first = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!l || isSection(raw) || isSection(l)) continue;
    if (chordTokens(l)) continue; // řádek jen s akordy
    first = l.replace(/^\s*\d+\s*[.):]\s*/, '').replace(/^[\s"„“‚'()–—-]+/, '');
    if (first) break;
  }
  if (!first) return '';
  const words = first.split(' ').filter(Boolean);
  const bare = (w) => w.replace(/[^\p{L}]/gu, '');
  const isUp = (w) => { const b = bare(w); return b.length >= 1 && b === b.toUpperCase() && b !== b.toLowerCase(); };
  const endsPhrase = (w) => /[,;:.!?…]$/.test(w);
  let take;
  // 1) nadpis velkými písmeny na začátku řádku
  let run = 0;
  while (run < words.length && run < 8 && isUp(words[run])) run++;
  if (run >= 2 && words.slice(0, run).map(bare).join('').length >= 5) take = words.slice(0, run);
  else {
    // 2) do první čárky/tečky, pokud je to po 3. až 5. slově; jinak prvních 5 slov a bez visící spojky nebo předložky
    let cut = -1;
    for (let i = 0; i < Math.min(words.length, max); i++) if (endsPhrase(words[i]) && i + 1 >= min) { cut = i + 1; break; }
    take = words.slice(0, cut > 0 ? cut : Math.min(words.length, max));
    if (cut < 0 && words.length > max) {
      while (take.length > min && DANGLING.has(bare(take[take.length - 1]).toLowerCase())) take.pop();
    }
  }
  let t = take.join(' ').replace(/[\s,;:.!?…–—\-"„“”‚'()]+$/u, '').replace(/^[\s"„“‚'()]+/u, '').trim();
  if (!bare(t)) return '';
  const letters = bare(t);
  if (letters.length >= 3 && letters === letters.toUpperCase()) t = t.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function guessTitle(text) {
  const lines = String(text || '').split(/\r?\n/);
  for (const l of lines) {
    if (!l.trim()) continue;
    if (l.trim().length <= 60 && !chordTokens(l) && !isSection(l) && !/\[[^\]]+\]/.test(l)) return l.trim().replace(/^[#\-–—*\s]+/, '').replace(/[\s:]+$/, '');
    break;
  }
  return '';
}

/** Převede text na jednoduchý řetězec pro fulltext (bez akordů). */
export function lyricsOnly(text, notation = 'cz') {
  return parseSong(text, notation)
    .filter((l) => l.t === 'lyric' || l.t === 'text')
    .map((l) => l.text)
    .join(' ');
}
