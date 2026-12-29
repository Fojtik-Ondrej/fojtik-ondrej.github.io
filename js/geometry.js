// Akordy podle souřadnic: AI u každé osnovy vrátí akordy a slabiky s vodorovnou polohou (x, 0 až 1000).
// Tady se slabiky zarovnají na text písně a každý akord se vloží před slabiku, která je mu nejblíž.
// Bez závislostí na prohlížeči (běží i v Node – testy).

/** "Hmi@170 C@590" → [{ t: 'Hmi', x: 170 }, ...] (seřazeno zleva doprava). Špatné položky se zahodí. */
export function parsePositions(v) {
  const items = Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' ? x.split(/\s+/) : [])) : String(v ?? '').split(/\s+/);
  const out = [];
  for (const tok of items) {
    const i = tok.lastIndexOf('@');
    if (i <= 0) continue;
    const x = parseFloat(tok.slice(i + 1).replace(',', '.'));
    if (!Number.isFinite(x) || x < -50 || x > 1100) continue;
    out.push({ t: tok.slice(0, i), x });
  }
  return out.sort((a, b) => a.x - b.x);
}

/** Pole staves od AI → [{ chords: [{ t, x }], syl: [{ t, x }] }]; vše, co nedává smysl, se vynechá. */
export function parseStaves(staves) {
  if (!Array.isArray(staves)) return [];
  const out = [];
  for (const s of staves) {
    if (!s || typeof s !== 'object') continue;
    const chords = parsePositions(s.chords);
    const syl = parsePositions(s.syl);
    if (chords.length || syl.length) out.push({ chords, syl });
  }
  return out;
}


const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')));

/**
 * AI vrátí zvlášť akordy {c, x, y} a řádky textu {y, syl}. Tady se každý akord přiřadí k prvnímu řádku textu POD ním
 * (akord nad osnovou i akord mezi řádkem textu a další osnovou patří textu pod osnovou, ke které je blíž shora).
 * Výsledek jde rovnou do applyGeometry: [{ chords: "Hmi@130 C@590", syl: "Ten@130 ob-@170 …" }, …] shora dolů.
 */
export function groupByLines(chords, lines) {
  const L = (Array.isArray(lines) ? lines : [])
    .map((l) => ({ y: num(l?.y), syl: typeof l?.syl === 'string' ? l.syl : '' }))
    .filter((l) => Number.isFinite(l.y) && parsePositions(l.syl).length)
    .sort((a, b) => a.y - b.y);
  if (!L.length) return [];
  const gaps = L.slice(1).map((l, i) => l.y - L[i].y).filter((g) => g > 0).sort((a, b) => a - b);
  const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 100;
  const buckets = L.map(() => []);
  for (const c of Array.isArray(chords) ? chords : []) {
    const name = typeof c?.c === 'string' ? c.c.replace(/[\s@]+/g, '') : '';
    const x = num(c?.x);
    const y = num(c?.y);
    if (!name || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    let k = L.findIndex((l) => l.y > y + 2); // první řádek textu pod akordem
    if (k < 0) k = L.length - 1;
    else if (k > 0 && L[k].y - y > pitch * 2.5 && y - L[k - 1].y < L[k].y - y) k -= 1; // daleko od obou: ber blíž
    buckets[k].push(`${name}@${x}`);
  }
  return L.map((l, i) => ({ chords: buckets[i].join(' '), syl: l.syl }));
}

const letters = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const TAGS = /\[[^\]\n]*\]/g;
const CLOSERS = /[,.;:!?…"'“”‘’»)\]]/;
const MAX_CELLS = 6e6;
const CHORD_BIAS = 15; // akord stojí o kousek vlevo od středu své slabiky

/**
 * Zarovná posloupnost písmen slabik (q) na úsek posloupnosti písmen textu (p): chybějící a přebývající písmena
 * se tolerují (překlepy AI), začátek a konec v textu jsou volné. Vrací pro každé písmeno q index v p nebo -1,
 * a počet přesně shodných písmen.
 */
export function alignLetters(q, p) {
  const n = q.length;
  const m = p.length;
  if (!n || !m || (n + 1) * (m + 1) > MAX_CELLS) return null;
  const W = m + 1;
  const dp = new Uint16Array((n + 1) * W);
  const tb = new Uint8Array((n + 1) * W); // 1 = shoda/záměna, 2 = písmeno q navíc, 3 = písmeno p navíc
  for (let i = 1; i <= n; i++) { dp[i * W] = i; tb[i * W] = 2; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = dp[(i - 1) * W + j - 1] + (q[i - 1] === p[j - 1] ? 0 : 1);
      const del = dp[(i - 1) * W + j] + 1;
      const ins = dp[i * W + j - 1] + 1;
      let best = sub;
      let t = 1;
      if (del < best) { best = del; t = 2; }
      if (ins < best) { best = ins; t = 3; }
      dp[i * W + j] = best;
      tb[i * W + j] = t;
    }
  }
  let bj = 0;
  for (let j = 1; j <= m; j++) if (dp[n * W + j] < dp[n * W + bj]) bj = j;
  const pos = new Array(n).fill(-1);
  const exact = new Array(n).fill(false);
  let i = n;
  let j = bj;
  while (i > 0) {
    const t = j === 0 ? 2 : tb[i * W + j];
    if (t === 1) { pos[i - 1] = j - 1; exact[i - 1] = q[i - 1] === p[j - 1]; i--; j--; }
    else if (t === 2) i--;
    else j--;
  }
  return { pos, exact, matched: exact.filter(Boolean).length };
}

/**
 * Vloží do textu akordy podle souřadnic.
 * text: text písně (bez akordů, nebo s akordy jen na řádcích složených z akordů); staves: řádky s akordy a slabikami
 * (viz groupByLines); normChord: sjednocení zápisu akordu.
 * Vrací { text, applied, notes }. Když se slabiky na text nepodaří spolehlivě zarovnat, text zůstane beze změny
 * a notes řekne proč.
 */
export function applyGeometry(text, staves, { normChord = (c) => c } = {}) {
  const src = String(text ?? '');
  const res = { text: src, applied: false, notes: [] };
  const st = parseStaves(staves).filter((s) => s.syl.length);
  if (!st.length) return res;

  const lines = src.split('\n');
  const plain = lines.map((l) => l.replace(TAGS, ''));
  // proud písmen textu: písmeno → (řádek, sloupec)
  const P = [];
  const where = [];
  plain.forEach((l, li) => { for (let c = 0; c < l.length; c++) { const ch = letters(l[c]); if (ch) { P.push(ch[0]); where.push({ li, c }); } } });

  // proud písmen slabik
  const Q = [];
  const owner = [];
  const sylList = [];
  st.forEach((s, si) => s.syl.forEach((y, yi) => {
    const lt = letters(y.t);
    if (!lt) return;
    const rec = { si, yi, x: y.x, from: Q.length, to: Q.length + lt.length, cont: /[-‐‑–]\s*$/.test(y.t), pos: -1, end: -1, exact: false };
    for (const ch of lt) { Q.push(ch); owner.push(rec); }
    sylList.push(rec);
  }));
  if (Q.length < 4) return res;
  const al = alignLetters(Q, P);
  if (!al) { res.notes.push('Souřadnice nešlo zpracovat (příliš dlouhý text).'); return res; }
  if (al.matched < Q.length * 0.8) { res.notes.push('Slabiky podle souřadnic nesedí s textem, akordy se nedaly určit.'); return res; }
  for (const y of sylList) {
    let first = -1;
    let last = -1;
    let ex = true;
    for (let k = y.from; k < y.to; k++) {
      if (al.pos[k] >= 0) { if (first < 0) first = al.pos[k]; last = al.pos[k]; }
      if (!al.exact[k]) ex = false;
    }
    if (first >= 0) { y.pos = first; y.end = last; y.exact = ex; }
  }

  // akordy → nejbližší slabika na téže osnově
  const placed = []; // { li, col, tag, x, order }
  const touched = new Set();
  let order = 0;
  st.forEach((s, si) => {
    const mine = sylList.filter((y) => y.si === si && y.pos >= 0);
    if (!mine.length) return;
    mine.forEach((y) => touched.add(where[y.pos].li));
    const gaps = mine.slice(1).map((y, k) => y.x - mine[k].x).sort((a, b) => a - b);
    const gap = gaps.length ? Math.max(25, gaps[Math.floor(gaps.length / 2)]) : 60;
    const last = mine[mine.length - 1];
    for (const c of s.chords) {
      const tag = normChord(c.t.replace(/^\(|\)$/g, ''));
      if (c.x + CHORD_BIAS > last.x + gap) { // za posledním slovem osnovy: nic pod ním není (pauza, mezihra)
        const w = where[last.end];
        let col = w.c + 1;
        while (col < plain[w.li].length && CLOSERS.test(plain[w.li][col])) col++;
        placed.push({ li: w.li, col, tag, x: c.x, order: order++ });
        continue;
      }
      let best = mine[0];
      for (const y of mine) if (Math.abs(y.x - c.x - CHORD_BIAS) < Math.abs(best.x - c.x - CHORD_BIAS)) best = y;
      const w = where[best.pos];
      placed.push({ li: w.li, col: w.c, tag, x: c.x, order: order++ });
    }
  });
  if (!placed.length) return res;

  // oprava mezer mezi slovy podle pomlček u slabik (k nebi, ne knebi)
  const spaceOps = []; // { li, col, add }
  for (let k = 0; k + 1 < sylList.length; k++) {
    const a = sylList[k];
    const b = sylList[k + 1];
    if (a.si !== b.si || a.pos < 0 || b.pos < 0 || !a.exact || !b.exact) continue;
    const wa = where[a.end];
    const wb = where[b.pos];
    if (wa.li !== wb.li) continue;
    const between = plain[wa.li].slice(wa.c + 1, wb.c);
    if (!a.cont && between === '' ) spaceOps.push({ li: wa.li, col: wa.c + 1, add: true });
    else if (a.cont && /^ $/.test(between)) spaceOps.push({ li: wa.li, col: wa.c + 1, add: false });
  }

  // sestavení řádků
  const out = lines.slice();
  for (const li of touched) {
    const l = plain[li];
    const ops = new Map();
    const at = (c) => { if (!ops.has(c)) ops.set(c, { space: false, drop: false, chords: [] }); return ops.get(c); };
    for (const p of placed.filter((q) => q.li === li)) at(p.col).chords.push(p);
    for (const o of spaceOps.filter((q) => q.li === li)) { if (o.add) at(o.col).space = true; else at(o.col).drop = true; }
    let s = '';
    for (let c = 0; c <= l.length; c++) {
      const o = ops.get(c);
      if (o) {
        if (o.space) s += ' ';
        for (const p of o.chords.sort((x, y) => x.x - y.x || x.order - y.order)) s += `[${p.tag}]`;
      }
      if (c < l.length && !(o && o.drop)) s += l[c];
    }
    out[li] = s;
  }
  res.text = out.join('\n');
  res.applied = true;
  return res;
}
