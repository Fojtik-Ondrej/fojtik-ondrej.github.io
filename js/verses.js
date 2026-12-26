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

/** Vloží akordy referenčního řádku do cílového řádku (bez akordů) na odpovídající slabiky. */
function transferLine(ref, targetLine) {
  const t = lineModel(targetLine);
  const nr = ref.starts.length;
  const nt = t.starts.length;
  const ins = [];
  for (const c of ref.chords) {
    let off;
    if (c.off >= ref.core.length) {
      off = t.core.length; // akord až na konci řádku
    } else if (!nr || !nt) {
      off = nt ? t.starts[0] : 0;
    } else {
      let k = 0;
      while (k + 1 < nr && ref.starts[k + 1] <= c.off) k++;
      const kt = Math.min(nt - 1, Math.round((k * nt) / nr));
      off = t.starts[kt];
    }
    ins.push({ off, tag: c.tag });
  }
  let out = '';
  let pos = 0;
  for (const it of ins) { out += t.plain.slice(pos, it.off) + `[${it.tag}]`; pos = it.off; }
  return out + t.plain.slice(pos);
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
  if (!rm.some((m) => m.chords.length)) return res;
  res.ref = ref.verse;
  const out = lines.slice();
  for (const tv of targets) {
    const n = rm.length;
    const m = tv.ly.length;
    let bad = n !== m;
    tv.ly.forEach((li, i) => {
      const r = rm[m <= n ? Math.min(i, n - 1) : i % n];
      const base = stripChords(lines[li]);
      const nt = syllableStarts(base.replace(REF_TAIL, '')).length;
      if (Math.abs(nt - r.starts.length) > 2) bad = true;
      out[li] = transferLine(r, base);
    });
    // akordy na samostatných řádcích v cílové sloce (u force) už nedávají smysl, ty se nechají být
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
