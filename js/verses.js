// Akordy ve slokách: sloky bez akordů dostanou akordy z první sloky podle řádků a slabik.
// Většina písní má v každé sloce stejné akordy na stejných slabikách, a to spolehlivěji spočítá kód než AI.
// Bez závislostí na prohlížeči (běží i v Node – testy).
import { parseSong } from './songtext.js';

const VOW = 'aeiouyáéíóúůýě';
const isV = (c) => !!c && VOW.includes(c);
const OBSTRUENT = 'pbtdkgfvszšžčchřc';

/**
 * Začátky slabik v řádku (posuny ve znacích). Slova bez samohlásky (k, s, v, z) se přilepí k následující slabice.
 * Heuristika pro češtinu: samohlásky, dvojhlásky ou/au/eu, slabikotvorné r/l mezi souhláskami.
 */
export function syllableStarts(plain) {
  const starts = [];
  let pending = null; // začátek slova bez samohlásky, které čeká na další slovo
  let lastEnd = 0;
  for (const w of String(plain).matchAll(/\p{L}+/gu)) {
    const word = w[0];
    const lw = word.toLowerCase();
    const base = w.index;
    const nuc = [];
    for (let i = 0; i < lw.length; i++) {
      const c = lw[i];
      if (isV(c)) {
        let j = i + 1;
        if ((c === 'o' || c === 'a' || c === 'e') && lw[j] === 'u') j++;
        nuc.push([i, j]);
        i = j - 1;
      } else if ((c === 'r' || c === 'l') && lw.length > 1 && !isV(lw[i - 1]) && !isV(lw[i + 1])) {
        nuc.push([i, i + 1]);
      }
    }
    if (pending !== null && !/^[ \t]*$/.test(plain.slice(lastEnd, base))) pending = null;
    if (!nuc.length) { if (pending === null) pending = base; lastEnd = base + word.length; continue; }
    for (let k = 0; k < nuc.length; k++) {
      if (k === 0) { starts.push(pending ?? base); pending = null; continue; }
      const a = nuc[k - 1][1];
      const b = nuc[k][0];
      const cl = lw.slice(a, b);
      const units = cl.replace(/ch/g, 'X');
      let off;
      if (units.length <= 1) off = a;
      else if (units.length === 2 && OBSTRUENT.includes(units[0]) && 'rl'.includes(units[1])) off = a;
      else off = a + (cl.startsWith('ch') ? 2 : 1);
      starts.push(base + off);
    }
    lastEnd = base + word.length;
  }
  return starts;
}

const TAG = /\[([^\]\n]*)\]/g;

function splitChords(line) {
  let plain = '';
  let last = 0;
  const chords = [];
  for (const m of line.matchAll(TAG)) {
    plain += line.slice(last, m.index);
    chords.push({ off: plain.length, tag: m[1] });
    last = m.index + m[0].length;
  }
  plain += line.slice(last);
  return { plain, chords };
}

const stripChords = (line) => line.replace(TAG, '');
const hasWords = (line) => /\p{L}/u.test(stripChords(line));
const REF_TAIL = /\s+Ref\.?\s*$/i; // "… duši. Ref." na konci řádku není zpívaný text, ale odkaz na refrén

const VERSE_HEAD = /^\s*(?:(\d+)\s*[.):]\s*(?:sloka)?|sloka\s*(\d+)\s*[.:]?)\s*$/i;
const OTHER_HEAD = /^\s*(?:refr[eé]n|ref\.?|předehra|mezihra|dohra|intro|outro|bridge|solo|přechod|coda|zpěv)\b[^\n]{0,16}$/i;

/** Rozdělí text na bloky podle nadpisů ("1. sloka", "Refrén"…). */
function blocks(lines) {
  const out = [];
  let cur = { head: -1, verse: null, from: 0, to: lines.length };
  out.push(cur);
  lines.forEach((ln, i) => {
    const v = VERSE_HEAD.exec(ln);
    const o = !v && OTHER_HEAD.test(ln) && !hasChordsIn(ln) && ln.trim().length <= 20;
    if (!v && !o) return;
    cur.to = i;
    cur = { head: i, verse: v ? Number(v[1] || v[2]) : null, from: i + 1, to: lines.length };
    out.push(cur);
  });
  return out;
}
const hasChordsIn = (s) => /\[[^\]\n]+\]/.test(s);

const lyricIdx = (lines, b) => {
  const r = [];
  for (let i = b.from; i < b.to; i++) if (hasWords(lines[i])) r.push(i);
  return r;
};

function lineModel(line) {
  const { plain, chords } = splitChords(line);
  const core = plain.replace(REF_TAIL, '');
  return { plain, core, chords, starts: syllableStarts(core) };
}

const wordStart = (plain, off) => off <= 0 || !/\p{L}/u.test(plain[off - 1]);

/** Nejbližší hodnota ze seřazeného seznamu (při shodě ta dřívější). */
function nearest(list, x) {
  let best = list[0];
  for (const v of list) if (Math.abs(v - x) < Math.abs(best - x)) best = v;
  return best;
}

/** Akordy vzorové sloky: číslo řádku, index slabiky (v řádku i v celé sloce), zda stojí na začátku slova, zda je až za koncem řádku. */
function verseChords(models) {
  const out = [];
  let cum = 0;
  models.forEach((m, line) => {
    m.cum = cum;
    for (const c of m.chords) {
      const end = c.off >= m.core.length || !m.starts.length;
      let k = m.starts.length;
      if (!end) { k = 0; while (k + 1 < m.starts.length && m.starts[k + 1] <= c.off) k++; }
      out.push({ line, k, g: cum + k, end, word: !end && wordStart(m.core, c.off), tag: c.tag });
    }
    cum += m.starts.length;
  });
  return out;
}

/** Index slabiky v řádku se stejným počtem slabik jinde: začátek řádku se drží začátku, konec se drží konce. */
const mapInLine = (k, nr, nt) => (nr === nt ? k : k < nr / 2 ? Math.min(k, nt - 1) : Math.max(0, nt - (nr - k)));

/**
 * Přenese akordy vzorové sloky na cílovou sloku.
 * Stejný počet řádků: po řádcích (začátek řádku ke začátku, konec ke konci). Jiný počet řádků: celá sloka se srovná
 * poměrem slabik. Akord, který ve vzoru stál na začátku slova (přízvučná slabika), se přisadí na nejbližší začátek slova.
 * Vrací nové řádky cílové sloky.
 */
function transferVerse(refModels, refChords, targetLines) {
  const tm = targetLines.map((l) => lineModel(stripChords(l)));
  // po řádcích jen když řádky opravdu odpovídají (stejný počet a podobný počet slabik); jinak se srovná celá sloka
  const byLine = refModels.length === tm.length && tm.every((m, i) => Math.abs(m.starts.length - refModels[i].starts.length) <= 3);
  const inserts = tm.map(() => []);
  const R = refModels.reduce((n, m) => n + m.starts.length, 0);
  const T = tm.reduce((n, m) => n + m.starts.length, 0);
  // celá sloka: pro každou cílovou slabiku řádek a posun
  const flat = [];
  tm.forEach((m, line) => m.starts.forEach((off) => flat.push({ line, off, word: wordStart(m.core, off) })));
  const flatWords = flat.map((f, i) => (f.word ? i : -1)).filter((i) => i >= 0);
  refChords.forEach((c, order) => {
    if (byLine) {
      const m = tm[c.line];
      const nr = refModels[c.line].starts.length;
      const nt = m.starts.length;
      if (c.end || !nt || !nr) { inserts[c.line].push({ off: m.core.length, tag: c.tag, order }); return; }
      let kt = mapInLine(c.k, nr, nt);
      if (c.word) {
        const ws = m.starts.map((o, i) => (wordStart(m.core, o) ? i : -1)).filter((i) => i >= 0);
        if (ws.length) kt = nearest(ws, kt);
      }
      inserts[c.line].push({ off: m.starts[kt], tag: c.tag, order });
      return;
    }
    if (!T || !R) { inserts[0].push({ off: 0, tag: c.tag, order }); return; }
    if (c.end) {
      const e = Math.min(T - 1, Math.max(0, Math.round(((refModels[c.line].cum + refModels[c.line].starts.length) * T) / R) - 1));
      const f = flat[e];
      inserts[f.line].push({ off: tm[f.line].core.length, tag: c.tag, order });
      return;
    }
    let g = Math.min(T - 1, Math.round((c.g * T) / R));
    if (c.word && flatWords.length) g = nearest(flatWords, g);
    const f = flat[g];
    inserts[f.line].push({ off: f.off, tag: c.tag, order });
  });
  return tm.map((m, i) => {
    let out = '';
    let pos = 0;
    for (const it of inserts[i].sort((x, y) => x.off - y.off || x.order - y.order)) { out += m.plain.slice(pos, it.off) + `[${it.tag}]`; pos = it.off; }
    return out + m.plain.slice(pos);
  });
}

/**
 * Doplní akordy do slok, které je nemají, podle první sloky s akordy.
 * force: akordy ve všech dalších slokách se zahodí a doplní se znovu (ruční oprava).
 * Vrací { text, filled: [čísla slok], mismatch: [čísla slok, které se liší od vzoru], ref: číslo vzorové sloky | null }.
 */
export function fillVerseChords(text, { force = false } = {}) {
  const src = String(text ?? '');
  const lines = src.split('\n');
  const bl = blocks(lines);
  const verses = bl.filter((b) => b.verse !== null).map((b) => ({ ...b, ly: lyricIdx(lines, b), chords: hasChordsIn(lines.slice(b.from, b.to).join('\n')) }));
  const res = { text: src, filled: [], mismatch: [], ref: null };
  const ref = verses.find((v) => v.chords && v.ly.length);
  if (!ref) return res;
  const targets = verses.filter((v) => v !== ref && v.ly.length && (force || !v.chords));
  if (!targets.length) return res;
  const rm = ref.ly.map((i) => lineModel(lines[i]));
  const rc = verseChords(rm);
  if (!rc.length) return res;
  res.ref = ref.verse;
  const R = rm.reduce((n, m) => n + m.starts.length, 0);
  const out = lines.slice();
  for (const tv of targets) {
    const tl = tv.ly.map((i) => lines[i]);
    const done = transferVerse(rm, rc, tl);
    tv.ly.forEach((li, i) => { out[li] = done[i]; });
    const same = tl.length === rm.length;
    const T = tl.reduce((n, l) => n + syllableStarts(stripChords(l).replace(REF_TAIL, '')).length, 0);
    let bad = Math.abs(T - R) > 2;
    if (same) tl.forEach((l, i) => { if (Math.abs(syllableStarts(stripChords(l).replace(REF_TAIL, '')).length - rm[i].starts.length) > 2) bad = true; });
    res.filled.push(tv.verse);
    if (bad) res.mismatch.push(tv.verse);
  }
  res.text = out.join('\n');
  return res;
}

/** Text s akordy nad řádky (starší zápis) převede na zápis [Am] přímo v řádku, ať s ním umí pracovat fillVerseChords. */
export function toInline(text, notation = 'cz') {
  const src = String(text ?? '');
  if (hasChordsIn(src)) return src;
  const out = [];
  for (const l of parseSong(src, notation)) {
    if (l.t === 'blank') out.push('');
    else if (l.t === 'section' || l.t === 'text') out.push(l.text);
    else if (l.t === 'chords') out.push(l.chords.filter((c) => c.tok || c.core).map((c) => `[${c.tok || c.core}]`).join(' '));
    else {
      let s = '';
      let p = 0;
      for (const c of [...l.chords].sort((a, b) => a.idx - b.idx)) { s += l.text.slice(p, c.idx) + `[${c.tok || c.core}]`; p = c.idx; }
      out.push(s + l.text.slice(p));
    }
  }
  return out.join('\n') + '\n';
}
