// Odstranění červeného (ručního) psaní z fotky před čtením: červený inkoust se přebarví na barvu papíru v okolí.
// Černý tisk zůstane. Pracuje s canvasem a vrací nový canvas (původní se nemění).

const BLOCK = 24;

/**
 * @returns {{ canvas: HTMLCanvasElement, removed: number }} removed = počet pixelů přebarvených (0 = nic červeného nenalezeno, vrací se původní canvas)
 */
export function removeRedInk(src, { dilate = 3 } = {}) {
  const w = src.width;
  const h = src.height;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;

  // 1) barva papíru: průměr nejsvětlejších ~40 % pixelů (vzorkujeme každý 5.)
  const hist = new Uint32Array(256);
  let sampled = 0;
  for (let i = 0; i < n; i += 5) {
    hist[(d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8]++;
    sampled++;
  }
  let acc = 0;
  let thr = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= sampled * 0.4) { thr = v; break; }
  }
  let pr = 0, pg = 0, pb = 0, pc = 0;
  for (let i = 0; i < n; i += 5) {
    const l = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    if (l >= thr) { pr += d[i * 4]; pg += d[i * 4 + 1]; pb += d[i * 4 + 2]; pc++; }
  }
  if (!pc) return { canvas: src, removed: 0 };
  const paper = [pr / pc, pg / pc, pb / pc];
  const bias = paper[0] - Math.max(paper[1], paper[2]); // papír může být sám o sobě do teplých odstínů

  // 2) maska červených pixelů (relativně k papíru, ať nevadí teplé světlo)
  const mask = new Uint8Array(n);
  let count = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = d[p], g = d[p + 1], b = d[p + 2];
    const mx = g > b ? g : b;
    if (r - mx - bias > 22 && r >= 1.12 * mx && ((r * 77 + g * 150 + b * 29) >> 8) > 60) { mask[i] = 1; count++; }
  }
  if (count < 40) return { canvas: src, removed: 0 };

  // 3) maska se zvětší, aby zmizely i okraje tahů (světlejší, nepravidelně růžové)
  const grown = grow(mask, w, h, dilate);

  // 4) barva papíru v okolí: průměr světlých nemaskovaných pixelů po blocích, mezi bloky se interpoluje
  const bw = Math.ceil(w / BLOCK);
  const bh = Math.ceil(h / BLOCK);
  const sum = new Float32Array(bw * bh * 3);
  const cnt = new Uint32Array(bw * bh);
  const lim = thr * 0.85;
  for (let y = 0; y < h; y++) {
    const by = Math.floor(y / BLOCK) * bw;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (grown[i]) continue;
      const p = i * 4;
      if (((d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8) < lim) continue; // tmavé = inkoust nebo stín
      const k = by + Math.floor(x / BLOCK);
      sum[k * 3] += d[p]; sum[k * 3 + 1] += d[p + 1]; sum[k * 3 + 2] += d[p + 2]; cnt[k]++;
    }
  }
  const bg = new Float32Array(bw * bh * 3);
  for (let k = 0; k < bw * bh; k++) {
    for (let c = 0; c < 3; c++) bg[k * 3 + c] = cnt[k] > 20 ? sum[k * 3 + c] / cnt[k] : paper[c];
  }
  const at = (bx, by, c) => bg[(Math.min(bh - 1, Math.max(0, by)) * bw + Math.min(bw - 1, Math.max(0, bx))) * 3 + c];

  // 5) přebarvení
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  for (let y = 0; y < h; y++) {
    const fy = y / BLOCK - 0.5;
    const y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!grown[i]) continue;
      const fx = x / BLOCK - 0.5;
      const x0 = Math.floor(fx), tx = fx - x0;
      const p = i * 4;
      for (let c = 0; c < 3; c++) {
        const top = at(x0, y0, c) * (1 - tx) + at(x0 + 1, y0, c) * tx;
        const bot = at(x0, y0 + 1, c) * (1 - tx) + at(x0 + 1, y0 + 1, c) * tx;
        d[p + c] = top * (1 - ty) + bot * ty;
      }
    }
  }
  out.getContext('2d').putImageData(img, 0, 0);
  return { canvas: out, removed: count };
}

/** Zvětší masku o r pixelů (čtverec, dvě oddělené průchody). */
function grow(mask, w, h, r) {
  if (!r) return mask;
  const tmp = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1e9;
    for (let x = 0; x < w; x++) if (mask[row + x]) last = x, tmp[row + x] = 1; else if (x - last <= r) tmp[row + x] = 1;
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) if (mask[row + x]) last = x; else if (last - x <= r) tmp[row + x] = 1;
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { const i = y * w + x; if (tmp[i]) last = y, out[i] = 1; else if (y - last <= r) out[i] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { const i = y * w + x; if (tmp[i]) last = y; else if (last - y <= r) out[i] = 1; }
  }
  return out;
}
