// Import písní: TXT / ChordPro, Word (.docx), PDF, fotky (OCR offline nebo AI).
import { layoutToText } from './layout.js';
import { guessTitle } from './songtext.js';
import { BOOK_PROMPT, BOOK_SCHEMA, parseBookPage } from './songbook.js';
import { AI_PROMPT, extractDirectives, parseAiResult, explainAiError, openaiText, filterOpenAiModels } from './aiparse.js';
import { aiConfig } from './settings.js';
import { removeRedInk } from './redink.js';

const BASE = new URL('../', import.meta.url).href; // kořen aplikace (funguje i v podsložce na GitHub Pages)
const abs = (p) => new URL(p, BASE).href;

const loaded = {};
function loadScript(src) {
  if (!loaded[src]) {
    loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Nepodařilo se načíst ' + src));
      document.head.appendChild(s);
    });
  }
  return loaded[src];
}

// ---------- pomocné: obrázky ----------

/** Načte obrázek z File/Blob do canvasu (s respektováním natočení z EXIF) a zmenší na rozumnou velikost. */
export async function imageToCanvas(blob, maxSide = 3200) {
  let bmp;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    bmp = await createImageBitmap(blob);
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

export function canvasToBlob(canvas, type = 'image/jpeg', q = 0.88) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, q));
}

// ---------- OCR (Tesseract, offline) ----------

let workerPromise = null;

async function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(abs('vendor/tesseract/tesseract.min.js'));
      const T = window.Tesseract;
      const worker = await T.createWorker(['ces', 'eng'], 1, {
        workerPath: abs('vendor/tesseract/worker.min.js'),
        corePath: abs('vendor/tesseract/core'),
        langPath: abs('vendor/tesseract/lang'),
        gzip: true,
        cacheMethod: 'none',
        workerBlobURL: false,
        logger: (m) => { if (getWorker.log) getWorker.log(m); },
      });
      await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300', tessedit_pageseg_mode: '6' });
      return worker;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  getWorker.log = onProgress;
  return workerPromise;
}

export async function ocrCanvas(canvas, { onProgress } = {}) {
  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas, {}, { blocks: true });
  const items = [];
  const pushWord = (w) => {
    if (!w || !w.text || !w.text.trim()) return;
    const b = w.bbox;
    items.push({ text: w.text.trim(), x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, conf: w.confidence });
  };
  if (Array.isArray(data.words) && data.words.length) data.words.forEach(pushWord);
  else for (const blk of data.blocks || []) for (const p of blk.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) pushWord(w);
  const confs = items.map((i) => i.conf).filter((c) => typeof c === 'number');
  const conf = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : 0;
  return { items, conf };
}

/** Načte OCR předem (stáhne se do mezipaměti a pak funguje i bez internetu). */
export async function warmUpOcr(onProgress) {
  await getWorker(onProgress);
}

export async function terminateOcr() {
  if (workerPromise) {
    try { (await workerPromise).terminate(); } catch { /* nic */ }
    workerPromise = null;
  }
}

// ---------- AI (ChatGPT / Claude, vlastní API klíč) ----------

export { AI_PROMPT } from './aiparse.js';

const SONG_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, author: { type: 'string' }, note: { type: 'string' }, text: { type: 'string' } },
  required: ['title', 'author', 'note', 'text'],
  additionalProperties: false,
};

export function checkNetwork(settings) {
  if (!settings.aiWifiOnly) return 'ok';
  const c = navigator.connection;
  if (!c || typeof c.type !== 'string') return 'unknown';
  if (c.type === 'wifi' || c.type === 'ethernet') return 'ok';
  if (c.type === 'unknown') return 'unknown';
  return 'blocked';
}

/** Otočí canvas o násobek 90° (po směru hodinových ručiček). */
export function rotateCanvas(canvas, deg) {
  const d = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (!d) return canvas;
  const out = document.createElement('canvas');
  const swap = d === 90 || d === 270;
  out.width = swap ? canvas.height : canvas.width;
  out.height = swap ? canvas.width : canvas.height;
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((d * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

async function toJpeg(src, maxSide = 2400) {
  if (!(src instanceof HTMLCanvasElement)) return src;
  const small = document.createElement('canvas');
  const sc = Math.min(1, maxSide / Math.max(src.width, src.height));
  small.width = Math.round(src.width * sc);
  small.height = Math.round(src.height * sc);
  small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
  return canvasToBlob(small, 'image/jpeg', 0.88);
}

async function readError(res, provider) {
  let msg = '';
  try { msg = (await res.json()).error?.message || ''; } catch { /* nic */ }
  const e = new Error(explainAiError(provider, res.status, msg));
  e.status = res.status;
  e.retryable = res.status === 429 || res.status >= 500;
  return e;
}

async function netFetch(url, init, provider) {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    const name = provider === 'anthropic' ? 'Claude' : 'ChatGPT';
    const err = new Error(`${name}: spojení se nepovedlo. Zkontroluj internet. Kdyby byl internet v pořádku, služba možná nepovoluje volání přímo z prohlížeče.`);
    err.retryable = true;
    throw err;
  }
}

/** Pošle obrázky AI (podle nastavení ChatGPT nebo Claude) a vrátí surový text odpovědi. */
async function aiCall(canvasOrBlobs, settings, { prompt, schema, schemaName = 'song', signal, maxSide = 2400 } = {}) {
  const { provider, key, model } = aiConfig(settings);
  if (!key) throw new Error(`Chybí API klíč ${provider === 'anthropic' ? 'ke Claude' : 'k ChatGPT'} (Nastavení → Rozpoznávání textu z fotek).`);
  const datas = [];
  for (const src of canvasOrBlobs) {
    const b = await toJpeg(src, maxSide);
    datas.push({ type: b.type || 'image/jpeg', data: await blobToBase64(b) });
  }
  if (provider === 'anthropic') {
    const content = datas.map((d) => ({ type: 'image', source: { type: 'base64', media_type: d.type, data: d.data } }));
    content.push({ type: 'text', text: prompt });
    const res = await netFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 16000, messages: [{ role: 'user', content }] }),
    }, provider);
    if (!res.ok) throw await readError(res, provider);
    const json = await res.json();
    return (json.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  }
  const content = [{ type: 'text', text: prompt }];
  for (const d of datas) content.push({ type: 'image_url', image_url: { url: `data:${d.type};base64,${d.data}`, detail: 'high' } });
  const call = (extra) => netFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    // modely s úvahou počítají „přemýšlení“ do limitu, proto velkorysý limit
    body: JSON.stringify({ model, max_completion_tokens: 16000, messages: [{ role: 'user', content }], ...extra }),
  }, provider);
  // nejdřív zkusíme vynutit platný JSON; když model schéma neumí, pošleme totéž bez něj
  let res = await call({ response_format: { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } } });
  if (res.status === 400) {
    const msg = await res.clone().json().then((j) => j.error?.message || '').catch(() => '');
    if (/response_format|json_schema|structured/i.test(msg)) res = await call({});
  }
  if (!res.ok) throw await readError(res, provider);
  return openaiText(await res.json());
}

/** Zopakuje volání při přetížení služby nebo výpadku sítě (429, 5xx, spojení). */
async function withRetry(fn, { tries = 4, signal } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (signal?.aborted || e?.name === 'AbortError' || !e?.retryable || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, [2500, 7000, 16000][i] ?? 16000));
    }
  }
}

/**
 * Pošle fotky jedné písničky AI a vrátí { title, author, note, text }.
 */
export async function aiRead(canvasOrBlobs, settings, { signal } = {}) {
  const raw = await withRetry(() => aiCall(canvasOrBlobs, settings, { prompt: AI_PROMPT, schema: SONG_SCHEMA, signal }), { signal });
  const r = parseAiResult(raw);
  if (!r.text.trim()) throw new Error('AI nevrátila žádný text. Zkus to znovu, případně s lépe nasvícenou fotkou.');
  return r;
}

/** Přečte jednu stranu zpěvníku: { kind, contents, songs } nebo { failed, reason }. */
export async function aiReadBookPage(canvas, settings, { signal } = {}) {
  const raw = await withRetry(() => aiCall([canvas], settings, { prompt: BOOK_PROMPT, schema: BOOK_SCHEMA, schemaName: 'songbook_page', signal, maxSide: 2600 }), { signal });
  return parseBookPage(raw);
}

/** Načte z účtu OpenAI seznam modelů (zároveň ověří, že klíč funguje a prohlížeč smí volat API). */
export async function listOpenAiModels(key, { signal } = {}) {
  if (!key) throw new Error('Nejdřív vlož API klíč.');
  const res = await netFetch('https://api.openai.com/v1/models', { signal, headers: { authorization: 'Bearer ' + key } }, 'openai');
  if (!res.ok) throw await readError(res, 'openai');
  return filterOpenAiModels((await res.json()).data);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ---------- PDF ----------

let pdfjsPromise = null;
async function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(abs('vendor/pdfjs/pdf.min.mjs')).then((m) => {
      m.GlobalWorkerOptions.workerSrc = abs('vendor/pdfjs/pdf.worker.min.mjs');
      return m;
    });
  }
  return pdfjsPromise;
}

/** Otevře PDF a vrátí { numPages, render(n, maxSide) → canvas, destroy() }. */
export async function openPdfDoc(file) {
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const doc = await task.promise;
  return {
    numPages: doc.numPages,
    async render(n, maxSide = 2600) {
      const page = await doc.getPage(n);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(4, maxSide / Math.max(v1.width, v1.height)) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      return c;
    },
    destroy() { try { task.destroy(); } catch { /* nevadí */ } },
  };
}

export async function readPdf(file, { notation = 'cz', onProgress, settings = {} } = {}) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const parts = [];
  const scanned = [];
  let meta = null;
  for (let p = 1; p <= doc.numPages; p++) {
    onProgress?.({ status: `PDF: strana ${p}/${doc.numPages}`, progress: (p - 1) / doc.numPages });
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items
      .filter((i) => i.str && i.str.trim())
      .map((i) => {
        const h = i.height || Math.abs(i.transform[3]) || 10;
        return { text: i.str, x: i.transform[4], y: vp.height - i.transform[5] - h, w: i.width, h };
      });
    const chars = items.reduce((s, i) => s + i.text.trim().length, 0);
    if (chars >= 15) parts.push({ page: p, text: layoutToText(items, { notation }) });
    else scanned.push(page);
  }
  // stránky bez textové vrstvy (sken) -> OCR / AI
  for (const page of scanned) {
    const vp = page.getViewport({ scale: 2.6 });
    const c = document.createElement('canvas');
    c.width = vp.width;
    c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const r = await readCanvas(c, { notation, onProgress, settings });
    parts.push({ page: page.pageNumber, text: r.text });
    if (r.via === 'ai') meta = meta || { title: r.title, author: r.author, note: r.note };
  }
  parts.sort((a, b) => a.page - b.page);
  return { text: parts.map((p) => p.text.trim()).join('\n\n') + '\n', scannedPages: scanned.length, meta };
}

// ---------- Word ----------

export async function readDocx(file) {
  await loadScript(abs('vendor/mammoth/mammoth.browser.min.js'));
  const res = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  // mammoth odděluje odstavce prázdným řádkem; v akordovém zápisu je každý odstavec jeden řádek
  const text = res.value.split('\n\n').join('\n');
  return { text: text.replace(/\n{3,}/g, '\n\n').trim() + '\n', messages: res.messages };
}

// ---------- společné ----------

/** Přečte jeden obrázek (canvas): offline OCR, nebo AI (podle nastavení, případně vynuceně přes `mode`). */
export async function readCanvas(canvas, { notation = 'cz', onProgress, settings = {}, mode, removeRed } = {}) {
  if (removeRed ?? settings.removeRed ?? true) canvas = removeRedInk(canvas).canvas;
  if ((mode || settings.ocrMode) === 'ai') {
    const net = checkNetwork(settings);
    if (net === 'blocked') throw new Error('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.');
    onProgress?.({ status: 'AI čte písničku…', progress: 0.4 });
    const r = await aiRead([canvas], settings);
    return { ...r, via: 'ai' };
  }
  onProgress?.({ status: 'Rozpoznávám text (offline)…', progress: 0 });
  const { items, conf } = await ocrCanvas(canvas, { onProgress });
  return { text: layoutToText(items, { notation }), via: 'ocr', conf };
}

/**
 * Hlavní vstup: soubor -> { text, title, artist, note, via, warnings[] }.
 */
export async function importFile(file, { notation = 'cz', onProgress, settings = {} } = {}) {
  const name = file.name || '';
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = file.type || '';
  const warnings = [];
  let text = '';
  let via = 'text';
  let meta = null;
  if (['txt', 'cho', 'chordpro', 'crd', 'pro', 'md'].includes(ext) || type.startsWith('text/')) {
    text = await file.text();
  } else if (ext === 'docx') {
    const r = await readDocx(file);
    text = r.text;
    via = 'docx';
    warnings.push('Word: zkontroluj zarovnání akordů nad slovy (v proporcionálním písmu se mohou posunout).');
  } else if (ext === 'doc') {
    throw new Error('Starý formát .doc neumím číst. Ulož soubor ve Wordu jako .docx a nahraj znovu.');
  } else if (ext === 'pdf' || type === 'application/pdf') {
    const r = await readPdf(file, { notation, onProgress, settings });
    text = r.text;
    via = r.scannedPages ? 'pdf+ocr' : 'pdf';
    meta = r.meta;
    if (r.scannedPages) warnings.push(`${r.scannedPages} stránek PDF byly skeny a prošly rozpoznáváním textu.`);
  } else if (type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'bmp', 'gif'].includes(ext)) {
    const canvas = await imageToCanvas(file);
    const r = await readCanvas(canvas, { notation, onProgress, settings });
    text = r.text;
    via = r.via;
    if (r.via === 'ai') meta = { title: r.title, author: r.author, note: r.note };
    if (r.via === 'ocr') warnings.push('Rozpoznáno offline. U ručně psaných poznámek a drobných akordů bývá potřeba ruční oprava (případně použij AI v Nastavení).');
  } else {
    throw new Error('Tento typ souboru neumím otevřít: ' + (name || type));
  }
  // řádky typu {title: Název} (ChordPro, někdy je napíše i AI) patří do polí, ne do textu
  const dir = extractDirectives(text);
  text = dir.text;
  const title = meta?.title || dir.title || guessTitle(text) || name.replace(/\.[^.]+$/, '');
  return { text, title, artist: meta?.author || dir.author || '', note: meta?.note || dir.note || '', via, warnings };
}
