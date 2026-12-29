// Narovnání mírně nakloněného skenu podle vodorovných čar (linky osnovy, řádky textu).
// AI pak měří polohu podél linek a akord s jeho slabikou leží na stejné svislici.

/** Úhel náklonu v stupních (kladný = čáry klesají doprava), nebo 0, když se nic jasného nenajde. */
export function detectSkew(canvas, { maxDeg = 4 } = {}) {
  const W = 720;
  const sc = Math.min(1, W / canvas.width);
  const w = Math.max(1, Math.round(canvas.width * sc));
  const h = Math.max(1, Math.round(canvas.height * sc));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const xs = [];
  const ys = [];
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  const thr = Math.min(170, (sum / (d.length / 4)) - 35);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < thr) { xs.push(x); ys.push(y); }
    }
  }
  if (xs.length < 500) return 0;
  const step = Math.max(1, Math.floor(xs.length / 150000));
  const diag = Math.ceil(Math.hypot(w, h)) + 2;
  const score = (deg) => {
    const t = (deg * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const hist = new Float64Array(diag * 2);
    for (let k = 0; k < xs.length; k += step) hist[Math.round(ys[k] * c - xs[k] * s) + diag]++;
    let r = 0;
    for (let k = 0; k < hist.length; k++) r += hist[k] * hist[k];
    return r;
  };
  let best = 0;
  let bestScore = score(0);
  const base = bestScore;
  for (let a = -maxDeg; a <= maxDeg + 1e-9; a += 0.25) {
    const sc2 = score(a);
    if (sc2 > bestScore) { bestScore = sc2; best = a; }
  }
  for (let a = best - 0.25; a <= best + 0.25 + 1e-9; a += 0.05) {
    const sc2 = score(a);
    if (sc2 > bestScore) { bestScore = sc2; best = a; }
  }
  // jen když je náklon znatelný a čáry jsou po narovnání zřetelně ostřejší
  return Math.abs(best) >= 0.2 && bestScore > base * 1.03 ? best : 0;
}

/** Vrátí narovnané plátno (nebo původní, když je rovné). Okraje se dobarví bílou. */
export function deskewCanvas(canvas, opts) {
  let deg = 0;
  try { deg = detectSkew(canvas, opts); } catch { deg = 0; }
  if (!deg) return canvas;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((-deg * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}
