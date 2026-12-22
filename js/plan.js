// Plánovač „zjednodušených akordů": najde transpozici a/nebo kapodastr, při kterých se písnička hraje nejsnáz.
import { simplifyChord, transposeChord, mod } from './music.js';
import { bestCost } from './shapes.js';

/**
 * chords: pole { chord (rozebraný), count }
 * options: { allowTranspose, allowCapo, level (1|2), maxCapo, maxUp, maxDown }
 * Vrací { t, c, cost, baseCost } – t = posun zvuku v půltónech, c = kapodastr (pražec).
 */
export function planSimplify(chords, options = {}) {
  const { allowTranspose = false, allowCapo = true, level = 1, maxCapo = 7, maxUp = 5, maxDown = 6 } = options;
  const simplified = chords.map(({ chord, count }) => ({ ch: simplifyChord(chord, level), count }));
  const cost = (shift) => {
    let sum = 0;
    for (const { ch, count } of simplified) sum += count * bestCost(transposeChord(ch, shift));
    return sum;
  };
  const baseCost = cost(0);
  let best = { t: 0, c: 0, cost: baseCost, score: baseCost };
  const ts = allowTranspose ? range(-maxDown, maxUp) : [0];
  const cs = allowCapo ? range(0, maxCapo) : [0];
  const total = simplified.reduce((a, x) => a + x.count, 0) || 1;
  for (const t of ts) {
    for (const c of cs) {
      const shift = mod(t - c);
      const raw = cost(shift);
      // malá pokuta za zásah do písničky, ať se nesahá na tóninu kvůli zanedbatelnému zisku
      const penalty = total * (Math.abs(t) * 0.35 + (c > 0 ? 0.25 + (c > 5 ? 0.5 : 0) : 0));
      const score = raw + penalty;
      if (score < best.score - 1e-9) best = { t, c, cost: raw, score };
    }
  }
  return { t: best.t, c: best.c, cost: best.cost, baseCost };
}

function range(a, b) {
  const r = [];
  for (let i = a; i <= b; i++) r.push(i);
  return r;
}
