// Řádky textu pod notami změřené offline čtečkou (OCR) a přiřazení akordů od AI k těmto řádkům.
// AI akordy čte dobře, ale polohy slabik si odhaduje; slova a jejich polohu proto změří OCR přímo z obrázku.
// Bez závislostí na prohlížeči (běží i v Node – testy). Souřadnice jsou všude v rozsahu 0 až 1000 (x zleva, y shora).

const strip = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const letters = (s) => strip(s).replace(/[^a-z]/g, '');
const CHORD_RE = /^[a-h](is|es|s)?(mi|m|maj|min|dim|aug|sus|add)?$/;
const DASH = /^[-‐‑–—]+$/;
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Vypadá slovo z OCR jako akord (i s chybami čtečky: "Ami?", "D'", "c/p")? */
export function looseChord(t) {
  const parts = String(t ?? '').split('/').map(letters).filter(Boolean);
  if (!parts.length) return false;
  return String(t).includes('/') ? parts.some((p) => CHORD_RE.test(p)) : CHORD_RE.test(parts[0]);
}

const charWeight = (ch) => (/[ilIjtfr.,;:'’!|-]/.test(ch) ? 0.5 : /[mwMW]/.test(ch) ? 1.5 : /\p{Lu}/u.test(ch) ? 1.2 : 1);

/** Slovo z OCR → slabiky (dělí se za pomlčkou) s odhadem polohy podle šířky písmen. */
function toSyllables(tok, W) {
  const pieces = tok.t.match(/[^-‐‑–—]+[-‐‑–—]?/g) || [tok.t];
  const weights = pieces.map((p) => [...p].reduce((a, ch) => a + charWeight(ch), 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let cum = 0;
  return pieces.map((p, i) => {
    const x0 = ((tok.x0 + (cum / total) * (tok.x1 - tok.x0)) / W) * 1000;
    cum += weights[i];
    const x1 = ((tok.x0 + (cum / total) * (tok.x1 - tok.x0)) / W) * 1000;
    return { t: p, x0, x1, x: (x0 + x1) / 2 };
  });
}

/**
 * Slova z OCR [{t, c (0–100), x0, x1, y0, y1}] v pixelech obrázku W×H → { rows, chordRows }.
 * rows: řádky textu [{ y, syl: [{t, x0, x1, x}] }] shora dolů; chordRows: řádky akordů [{ y, toks: [{t, x}] }].
 */
export function buildRows(words, W, H) {
  let toks = (Array.isArray(words) ? words : [])
    .map((w) => ({ t: String(w?.t ?? '').trim(), c: Number(w?.c) || 0, x0: +w?.x0, x1: +w?.x1, y0: +w?.y0, y1: +w?.y1 }))
    .filter((w) => w.t && w.x1 > w.x0 && w.y1 > w.y0 && [w.x0, w.x1, w.y0, w.y1].every(Number.isFinite));
  if (!toks.length || !(W > 0) || !(H > 0)) return { rows: [], chordRows: [] };
  const hMed = median(toks.filter((w) => w.c >= 85 && letters(w.t).length >= 3).map((w) => w.y1 - w.y0)) || 20;
  const yc = (w) => (w.y0 + w.y1) / 2;
  toks.sort((a, b) => a.x0 - b.x0);

  // osamocená pomlčka (nebo pomlčka na začátku slova) patří k předchozí slabice
  const leftNeighbour = (w) => {
    let best = null;
    for (const o of toks) {
      if (o === w || DASH.test(o.t) || o.x0 >= w.x0 || w.x0 - o.x1 > 40 || Math.abs(yc(o) - yc(w)) >= hMed * 0.7) continue;
      if (!best || o.x0 > best.x0) best = o; // slovo, které začíná nejblíž před pomlčkou (rámeček bývá širší, než slovo)
    }
    return best;
  };
  for (const w of toks) {
    if (DASH.test(w.t)) { const l = leftNeighbour(w); if (l) { if (!/[-‐‑–—]$/.test(l.t)) l.t += '-'; l.cut = Math.min(l.cut ?? Infinity, w.x0); } w.drop = true; }
    else if (/^[-‐‑–—]/.test(w.t)) { const l = leftNeighbour(w); if (l && !/[-‐‑–—]$/.test(l.t)) l.t += '-'; w.t = w.t.replace(/^[-‐‑–—]+/, ''); }
  }
  toks = toks.filter((w) => !w.drop && w.t && w.c >= 55 && (w.y1 - w.y0) >= hMed * 0.5 && (w.y1 - w.y0) <= hMed * 3.2);
  toks = toks.filter((w) => { const n = letters(w.t).length; return n >= 2 || (n === 1 && w.c >= 85); });

  // řádky podle svislé polohy
  toks.sort((a, b) => yc(a) - yc(b));
  const groups = [];
  for (const w of toks) {
    const g = groups[groups.length - 1];
    if (g && yc(w) - g.ySum / g.list.length <= hMed * 0.55) { g.list.push(w); g.ySum += yc(w); } else groups.push({ list: [w], ySum: yc(w) });
  }
  // typická šířka písmene (OCR někdy vrátí příliš široký nebo příliš úzký rámeček slova)
  const wordWeight = (t) => [...t].reduce((a, ch) => a + charWeight(ch), 0);
  const cw = median(toks.filter((w) => w.c >= 85 && /^\p{L}{4,}$/u.test(w.t)).map((w) => (w.x1 - w.x0) / wordWeight(w.t))) || 0;
  const rows = [];
  const chordRows = [];
  for (const g of groups) {
    const list = g.list.sort((a, b) => a.x0 - b.x0);
    list.forEach((w, i) => {
      const next = list[i + 1];
      if (w.cut > w.x0) w.x1 = Math.min(w.x1, w.cut - 1);
      if (next && w.x1 > next.x0) w.x1 = Math.max(w.x0 + 4, next.x0 - 1);
      const exp = cw ? wordWeight(w.t) * cw : 0;
      if (exp && w.x1 - w.x0 < exp * 0.65) w.x1 = Math.min(w.x0 + exp, next ? next.x0 - 3 : Infinity);
    });
    const y = (g.ySum / list.length / H) * 1000;
    const nChord = list.filter((w) => looseChord(w.t)).length;
    if (nChord / list.length >= 0.6) {
      chordRows.push({ y, toks: list.map((w) => ({ t: w.t, x: ((w.x0 + w.x1) / 2 / W) * 1000 })) });
      continue;
    }
    const strong = list.filter((w) => w.c >= 60 && letters(w.t).length >= 2).reduce((a, w) => a + letters(w.t).length, 0);
    if (strong < 4) continue; // zbytky osnovy, ne text
    rows.push({ y, syl: list.flatMap((w) => toSyllables(w, W)) });
  }
  return { rows, chordRows };
}

const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')));

/**
 * Akordy od AI [{c, x, y}] → řádky pro applyGeometry: každý akord patří prvnímu řádku textu POD ním.
 * Akord nad osnovou i akord mezi řádkem textu a další osnovou tak patří textu pod osnovou, ke které je blíž shora.
 * Svislou polohu akordů v jednom řádku sjednotí (medián) a podle akordů přečtených OCR ji upřesní;
 * vodorovnou polohu upřesní podle stejného akordu přečteného OCR, je-li poblíž.
 * Vrací { staves, notes }.
 */
export function stavesFromOcr(chords, ocr) {
  const out = { staves: [], notes: [] };
  const rows = ocr?.rows || [];
  if (!rows.length) return out;
  let list = (Array.isArray(chords) ? chords : [])
    .map((c) => ({ t: typeof c?.c === 'string' ? c.c.replace(/[\s@]+/g, '') : '', x: num(c?.x), y: num(c?.y) }))
    .filter((c) => c.t && Number.isFinite(c.x) && Number.isFinite(c.y));
  if (!list.length) return out;
  if (list.every((c) => c.x <= 1.5 && c.y <= 1.5)) list = list.map((c) => ({ ...c, x: c.x * 1000, y: c.y * 1000 })); // AI vrátila 0 až 1

  // akordy v jednom řádku mají stejné y
  list.sort((a, b) => a.y - b.y);
  const clusters = [];
  for (const c of list) {
    const k = clusters[clusters.length - 1];
    if (k && c.y - k.list[k.list.length - 1].y <= 30) k.list.push(c); else clusters.push({ list: [c] });
  }
  const byRow = new Map();
  let dropped = 0;
  for (const k of clusters) {
    let y = median(k.list.map((c) => c.y));
    const cr = (ocr.chordRows || []).filter((r) => Math.abs(r.y - y) <= 45).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
    if (cr) y = cr.y;
    const row = rows.find((r) => r.y > y + 3);
    if (!row || row.y - y > 260) { dropped += k.list.length; continue; }
    for (const c of k.list) {
      let x = c.x;
      if (cr) { // stejný akord přečtený OCR těsně vedle: jeho poloha je přesnější než odhad AI
        const root = letters(c.t.replace(/^\(/, ''))[0];
        const hit = cr.toks.filter((t) => letters(t.t)[0] === root && Math.abs(t.x - c.x) <= 45).sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0];
        if (hit) x = hit.x;
      }
      // lidé zarovnávají LEVÝ okraj akordu se začátkem slabiky: široké akordy (Cmaj7, D/G) mají střed dál vpravo
      const half = Math.min(40, Math.max(5, 6.2 * c.t.replace(/[()]/g, '').length));
      if (!byRow.has(row)) byRow.set(row, []);
      byRow.get(row).push({ t: c.t, x: x - half + 8 });
    }
  }
  if (dropped) out.notes.push(`${dropped} ${dropped === 1 ? 'akord' : dropped < 5 ? 'akordy' : 'akordů'} se nepodařilo přiřadit k žádnému řádku textu.`);
  out.staves = [...byRow.entries()].sort((a, b) => a[0].y - b[0].y).map(([row, ch]) => ({ chords: ch.sort((a, b) => a.x - b.x), syl: row.syl }));
  return out;
}
