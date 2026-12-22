// Hmaty na kytaru: ověřené základní hmaty + generátor pro libovolný akord + SVG diagram.
import { parseChord, mod } from './music.js';

export const OPEN_PC = [4, 9, 2, 7, 11, 4]; // E A D G H e

const pcAt = (s, f) => (OPEN_PC[s] + f) % 12;

// Ověřené „kovbojské" a běžné hmaty. Struny zleva: nejhlubší E … nejvyšší e. x = nehraje.
const CURATED_SRC = [
  ['C', 'x32010'], ['C', 'x35553'], ['Cmaj7', 'x32000'], ['C7', 'x32310'], ['Cadd9', 'x32030'], ['Cm', 'x35543'], ['C/G', '332010'], ['C/E', '032010'],
  ['D', 'xx0232'], ['D', 'x57775'], ['Dm', 'xx0231'], ['D7', 'xx0212'], ['Dm7', 'xx0211'], ['Dmaj7', 'xx0222'], ['Dsus2', 'xx0230'], ['Dsus4', 'xx0233'], ['D/F#', '200232'], ['Dm/F', '100231'],
  ['E', '022100'], ['Em', '022000'], ['E7', '020100'], ['Em7', '022030'], ['E7', '022130'], ['Emaj7', '021100'], ['Esus4', '022200'], ['E5', '022xxx'],
  ['F', 'xx3211'], ['F', '133211'], ['Fmaj7', 'xx3210'], ['Fm', '133111'], ['F7', '131211'], ['Fm7', '131111'],
  ['G', '320003'], ['G', '320033'], ['G', '355433'], ['G7', '320001'], ['Gmaj7', '320002'], ['Gm', '355333'], ['G6', '320000'], ['Gsus4', '330013'], ['G/B', 'x20003'],
  ['A', 'x02220'], ['A', '577655'], ['Am', 'x02210'], ['A7', 'x02020'], ['Am7', 'x02010'], ['Amaj7', 'x02120'], ['Asus2', 'x02200'], ['Asus4', 'x02230'], ['Am/G', '302210'], ['Am/E', '002210'], ['A/C#', 'x42220'], ['Am/C', 'x32210'], ['A5', 'x022xx'],
  ['B', 'x24442'], ['Bm', 'x24432'], ['B7', 'x21202'], ['Bm7', 'x20202'], ['Bm7', 'x24232'],
  ['Bb', 'x13331'], ['Bbm', 'x13321'], ['Bb', '688766'], ['Bbmaj7', 'x13231'], ['Bb7', 'x13131'],
  ['F#m', '244222'], ['F#', '244322'], ['F#7', '242322'], ['F#m7', '242222'], ['C#m', 'x46654'], ['C#', 'x46664'], ['G#m', '466444'],
  ['Eb', 'x65343'], ['Ebm', 'x68876'], ['Ab', '466544'], ['Abm', '466444'], ['Db', 'x46664'],
];

const num = (c) => (c === 'x' ? -1 : parseInt(c, 36));

function chordKey(ch) {
  return `${ch.root}|${ch.quality.intervals.join(',')}|${ch.bass === null || ch.bass === undefined ? '' : ch.bass}`;
}

/** Analýza hmatu: prsty, příčka. */
export function analyze(frets) {
  const fretted = [];
  frets.forEach((f, s) => { if (f > 0) fretted.push({ s, f }); });
  const open = frets.filter((f) => f === 0).length;
  const muted = frets.filter((f) => f < 0).length;
  if (!fretted.length) return { fingers: 0, barre: null, mini: 0, minFret: 0, maxFret: 0, span: 0, open, muted };
  const minFret = Math.min(...fretted.map((x) => x.f));
  const maxFret = Math.max(...fretted.map((x) => x.f));
  const atMin = fretted.filter((x) => x.f === minFret).map((x) => x.s);
  let barre = null;
  const used = new Set();
  if (atMin.length >= 2) {
    const from = Math.min(...atMin);
    const to = Math.max(...atMin);
    let ok = true;
    for (let s = from; s <= to; s++) if (frets[s] < minFret) ok = false; // otevřená / tlumená struna uvnitř příčky
    if (ok) {
      barre = { fret: minFret, from, to, full: to - from >= 3 };
      for (let s = from; s <= to; s++) if (frets[s] === minFret) used.add(s);
    }
  }
  let fingers = barre ? 1 : 0;
  let mini = 0;
  // zbylé protlačené struny: sousední struny na stejném pražci = jeden prst (malá příčka)
  const rest = fretted.filter((x) => !used.has(x.s));
  const byFret = new Map();
  for (const x of rest) {
    if (!byFret.has(x.f)) byFret.set(x.f, []);
    byFret.get(x.f).push(x.s);
  }
  for (const [, ss] of byFret) {
    ss.sort((a, b) => a - b);
    let groups = 0;
    let prev = null;
    let runLen = 0;
    for (const s of ss) {
      if (prev !== null && s === prev + 1) runLen++;
      else { groups++; runLen = 1; }
      if (runLen === 2) mini++;
      prev = s;
    }
    fingers += groups;
  }
  return { fingers, barre, mini, minFret, maxFret, span: maxFret - minFret, open, muted };
}

export function shapeCost(frets) {
  const a = analyze(frets);
  let c = 0.8 * a.fingers;
  if (a.barre) c += a.barre.full ? 3 : 1.2;
  c += 0.8 * a.mini;
  c += Math.max(0, a.span - 2) * 1.2;
  c += 0.25 * a.minFret;
  c += 0.4 * a.muted;
  c -= 0.3 * a.open;
  return c;
}

/** Ověří, že hmat opravdu zní jako daný akord. */
export function validateShape(frets, ch) {
  const tones = new Set(ch.quality.intervals.map((i) => mod(ch.root + i)));
  const req = new Set(ch.quality.required.map((i) => mod(ch.root + i)));
  const low = ch.bass === null || ch.bass === undefined ? ch.root : ch.bass;
  const sounding = [];
  for (let s = 0; s < 6; s++) if (frets[s] >= 0) sounding.push(pcAt(s, frets[s]));
  if (sounding.length < (ch.quality.power ? 2 : 4)) return false;
  if (sounding[0] !== low) return false;
  if (!sounding.every((p) => tones.has(p) || p === low)) return false;
  const have = new Set(sounding);
  for (const r of req) if (!have.has(r)) return false;
  // žádné tlumené struny uprostřed
  let seen = false;
  let gap = false;
  for (let s = 0; s < 6; s++) {
    if (frets[s] >= 0) { if (gap) return false; seen = true; } else if (seen) gap = true;
  }
  return analyze(frets).fingers <= 4;
}

function generate(ch) {
  const tones = new Set(ch.quality.intervals.map((i) => mod(ch.root + i)));
  if (ch.bass !== null && ch.bass !== undefined) tones.add(ch.bass);
  const found = new Map();
  for (let w = 1; w <= 12; w++) {
    const opts = [];
    for (let s = 0; s < 6; s++) {
      const o = [-1];
      if (w <= 2 && tones.has(pcAt(s, 0))) o.push(0); // otevřené struny jen v první poloze
      for (let f = w; f <= w + 3; f++) if (tones.has(pcAt(s, f))) o.push(f);
      opts.push(o);
    }
    const cur = [];
    const rec = (s) => {
      if (s === 6) {
        if (validateShape(cur, ch)) {
          const key = cur.join(',');
          if (!found.has(key)) found.set(key, cur.slice());
        }
        return;
      }
      for (const f of opts[s]) { cur[s] = f; rec(s + 1); }
    };
    rec(0);
  }
  return [...found.values()];
}

const curatedMap = new Map();
for (const [name, str] of CURATED_SRC) {
  const ch = parseChord(name, 'int');
  if (!ch) continue;
  const frets = str.split('').map(num);
  if (frets.length !== 6) continue;
  const k = chordKey(ch);
  if (!curatedMap.has(k)) curatedMap.set(k, []);
  curatedMap.get(k).push({ frets, ch, str });
}
export const CURATED = curatedMap;
export const CURATED_LIST = CURATED_SRC;

const cache = new Map();

/** Seznam hmatů pro akord (nejlehčí první, vybrané polohy se liší). */
export function getShapes(ch, max = 6) {
  if (!ch) return [];
  const key = chordKey(ch);
  if (cache.has(key)) return cache.get(key).slice(0, max);
  const out = [];
  const push = (frets, curated) => {
    if (out.some((o) => o.frets.join() === frets.join())) return;
    const a = analyze(frets);
    out.push({ frets, cost: shapeCost(frets), curated, base: a.minFret, barre: a.barre, analysis: a });
  };
  const cur = (curatedMap.get(key) || []).filter((c) => validateShape(c.frets, ch));
  for (const c of cur) push(c.frets, true);
  const gen = generate(ch).map((f) => ({ f, c: shapeCost(f) })).sort((a, b) => a.c - b.c);
  for (const g of gen) {
    if (out.length >= 8) break;
    if (out.some((o) => o.frets.join() === g.f.join())) continue;
    const a = analyze(g.f);
    // různé polohy: nový hmat musí být aspoň 3 pražce od ostatních
    if (out.some((o) => Math.abs(o.base - a.minFret) < 3)) continue;
    push(g.f, false);
  }
  // seřadit: nejlehčí první, ale ověřené (curated) mají přednost při podobné obtížnosti
  const rank = (o) => o.cost - (o.curated ? 1.5 : 0);
  out.sort((x, y) => rank(x) - rank(y));
  cache.set(key, out);
  return out.slice(0, max);
}

/** Obtížnost nejlehčího hmatu (pro plánování zjednodušení). */
export function bestCost(ch) {
  const s = getShapes(ch, 1)[0];
  return s ? s.cost : 15;
}

/** SVG diagram hmatu. Barvy přebírá z CSS (currentColor). */
export function diagramSVG(shape, { width = 150 } = {}) {
  const frets = shape.frets;
  const a = analyze(frets);
  const nutVisible = a.maxFret <= 5;
  const base = nutVisible ? 1 : a.minFret;
  const rows = 5;
  const W = 150;
  const H = 190;
  const left = 34;
  const right = W - 22;
  const top = 52;
  const sx = (right - left) / 5;
  const fh = 26;
  const x = (s) => left + s * sx;
  const rowY = (f) => top + (f - base + 0.5) * fh;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${width}" height="${(width * H) / W}" role="img" aria-label="Hmat ${frets.map((f) => (f < 0 ? 'x' : f)).join(' ')}" fill="none" stroke="currentColor" stroke-linecap="round">`;
  // pražce
  for (let r = 0; r <= rows; r++) {
    const y = top + r * fh;
    svg += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke-width="${r === 0 && nutVisible ? 5 : 1.2}" opacity="${r === 0 && nutVisible ? 1 : 0.55}"/>`;
  }
  // struny
  for (let s = 0; s < 6; s++) svg += `<line x1="${x(s)}" y1="${top}" x2="${x(s)}" y2="${top + rows * fh}" stroke-width="${1.6 - s * 0.15}" opacity="0.75"/>`;
  // značky nahoře
  for (let s = 0; s < 6; s++) {
    const f = frets[s];
    if (f < 0) svg += `<g stroke-width="2"><line x1="${x(s) - 5}" y1="${top - 18}" x2="${x(s) + 5}" y2="${top - 8}"/><line x1="${x(s) + 5}" y1="${top - 18}" x2="${x(s) - 5}" y2="${top - 8}"/></g>`;
    else if (f === 0) svg += `<circle cx="${x(s)}" cy="${top - 13}" r="5" stroke-width="1.8"/>`;
  }
  // příčka
  if (a.barre) {
    const y = rowY(a.barre.fret);
    svg += `<rect x="${x(a.barre.from) - 8}" y="${y - 9}" width="${x(a.barre.to) - x(a.barre.from) + 16}" height="18" rx="9" fill="currentColor" stroke="none"/>`;
  }
  // tečky
  for (let s = 0; s < 6; s++) {
    const f = frets[s];
    if (f > 0 && !(a.barre && f === a.barre.fret && s >= a.barre.from && s <= a.barre.to)) {
      svg += `<circle cx="${x(s)}" cy="${rowY(f)}" r="9" fill="currentColor" stroke="none"/>`;
    }
  }
  if (!nutVisible) svg += `<text x="${left - 10}" y="${rowY(base) + 5}" text-anchor="end" font-size="14" fill="currentColor" stroke="none" font-family="system-ui, sans-serif">${base}.</text>`;
  svg += '</svg>';
  return svg;
}
