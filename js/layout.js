// Skládání textu s akordy z pozic slov (OCR, PDF): akordy se přiřadí na přesný znak textu pod nimi.
import { asChord } from './songtext.js';

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Zkusí opravit typické OCR chyby v akordu (Arn -> Am). Vrací text akordu nebo null. */
export function fixChordToken(tok, notation = 'cz') {
  if (asChord(tok, notation)) return tok;
  const variants = [
    tok.replace(/rn/g, 'm'),
    tok.replace(/[.,;:]+$/, ''),
    tok.replace(/rn/g, 'm').replace(/[.,;:]+$/, ''),
    tok.replace(/^0/, 'D'),
    tok.replace(/ı/g, '1').replace(/[lI]$/, '1'),
  ];
  for (const v of variants) if (v !== tok && asChord(v, notation)) return v;
  return null;
}

/**
 * items: [{ text, x, y, w, h }] – y je horní okraj, x levý okraj. Vrací text písničky.
 * Pozor: souřadnice musí mít počátek vlevo nahoře (u PDF je potřeba je převrátit před voláním).
 */
export function layoutToText(items, { notation = 'cz' } = {}) {
  // 1) rozdělit na slova s odhadem pozice
  const tokens = [];
  for (const it of items) {
    const text = String(it.text || '');
    if (!text.trim()) continue;
    const per = it.w / Math.max(1, text.length);
    for (const m of text.matchAll(/\S+/g)) {
      tokens.push({ text: m[0], x: it.x + m.index * per, w: m[0].length * per, y: it.y, h: it.h, yc: it.y + it.h / 2 });
    }
  }
  if (!tokens.length) return '';
  const H = median(tokens.map((t) => t.h)) || 10;
  const cw = median(tokens.map((t) => t.w / t.text.length)) || 8;

  // 2) shlukovat do řádků podle svislé polohy
  tokens.sort((a, b) => a.yc - b.yc || a.x - b.x);
  const lines = [];
  for (const t of tokens) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(t.yc - last.yc) <= 0.55 * Math.max(H, t.h)) {
      last.tokens.push(t);
      last.yc = last.tokens.reduce((s, x) => s + x.yc, 0) / last.tokens.length;
    } else lines.push({ tokens: [t], yc: t.yc });
  }
  for (const l of lines) l.tokens.sort((a, b) => a.x - b.x);

  // 3) klasifikace: akordový řádek?
  for (const l of lines) {
    let chords = 0;
    let ok = true;
    const loose = [];
    for (const t of l.tokens) {
      const fixed = fixChordToken(t.text, notation);
      if (fixed) { t.chordText = fixed; chords++; }
      else if (/^[|:/\\\-–—.%*]+$|^x\d+$|^\d+x$/i.test(t.text)) t.filler = true;
      else if (/^[a-h][#b]?(m|maj|sus|dim|aug|add|\d)*$/.test(t.text)) loose.push(t); // OCR přečetlo „C" jako „c"
      else if (t.text.length > 3 || /[a-zá-ž]{3,}/.test(t.text)) ok = false;
    }
    // malá písmena považuj za akordy jen na řádku, kde už nějaký jistý akord je
    if (chords > 0 && ok && loose.length) {
      for (const t of loose) {
        const up = t.text[0].toUpperCase() + t.text.slice(1);
        if (asChord(up, notation)) { t.chordText = up; chords++; } else ok = false;
      }
    } else if (loose.length) ok = false;
    // tokeny bez jediného písmene (číslice, šum z OCR) se do poměru nepočítají
    const effective = l.tokens.filter((t) => /\p{L}/u.test(t.text)).length || 1;
    l.isChords = chords > 0 && ok && chords / effective >= 0.6;
    // zbloudilé znaky ze šumu na fotce (| . ' atd.) – řádek bez písmen a číslic
    l.noise = chords === 0 && l.tokens.every((t) => !/[\p{L}\p{N}]/u.test(t.text));
  }
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].noise) lines.splice(i, 1);

  // 4) bloky: akordový řádek + text pod ním
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.isChords) {
      const next = lines[i + 1];
      if (next && !next.isChords && next.yc - l.yc < 2.7 * H) {
        blocks.push({ yc: l.yc, chords: l, lyric: next });
        i++;
      } else blocks.push({ yc: l.yc, chords: l, lyric: null });
    } else blocks.push({ yc: l.yc, chords: null, lyric: l });
  }
  // typická vzdálenost sousedních řádků; výrazně větší mezera = prázdný řádek
  const lineGaps = [];
  for (let i = 1; i < lines.length; i++) lineGaps.push(lines[i].yc - lines[i - 1].yc);
  const pitch = median(lineGaps) || 1.5 * H;
  const first = (b) => (b.chords || b.lyric).yc;
  const lastOf = (b) => (b.lyric || b.chords).yc;

  // 5) sestavit text
  const out = [];
  blocks.forEach((b, i) => {
    if (i > 0 && first(b) - lastOf(blocks[i - 1]) > 1.55 * pitch) out.push('');
    if (b.lyric) {
      const { text, map } = lyricString(b.lyric.tokens);
      if (b.chords) out.push(chordString(b.chords.tokens, map, text.length));
      out.push(text);
    } else out.push(chordString(b.chords.tokens, null, 0, cw));
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function lyricString(tokens) {
  let text = '';
  const map = [];
  for (const t of tokens) {
    if (text) text += ' ';
    map.push({ start: text.length, len: t.text.length, x: t.x, w: t.w });
    text += t.text;
  }
  return { text, map };
}

function idxFor(x, map, length) {
  if (!map.length) return 0;
  if (x <= map[0].x) return 0;
  for (let i = 0; i < map.length; i++) {
    const m = map[i];
    if (x < m.x + m.w) {
      const per = m.w / Math.max(1, m.len);
      return m.start + Math.max(0, Math.min(m.len, Math.round((x - m.x) / per)));
    }
    const n = map[i + 1];
    if (n && x < n.x) {
      // mezi slovy: bližší začátek
      return x - (m.x + m.w) < n.x - x ? m.start + m.len : n.start;
    }
  }
  return length;
}

function chordString(tokens, map, length, cw = 8) {
  let line = '';
  let cursor = 0;
  let firstX = tokens[0].x;
  for (const t of tokens) {
    const txt = t.chordText || t.text;
    let want;
    if (map) want = idxFor(t.x, map, length);
    else want = Math.round((t.x - firstX) / cw); // samostatný akordový řádek: rozestupy podle šířky znaku
    if (!map) want = Math.max(want, cursor ? cursor + 1 : 0);
    const pos = Math.max(want, cursor ? cursor + 1 : 0);
    line += ' '.repeat(Math.max(0, pos - line.length)) + txt;
    cursor = line.length;
  }
  return line.replace(/\s+$/, '');
}
