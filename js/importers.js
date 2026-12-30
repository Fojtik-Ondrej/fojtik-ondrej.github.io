// Import písní: TXT / ChordPro, Word (.docx), PDF, fotky (OCR offline nebo AI).
import { layoutToText } from './layout.js';
import { guessTitle, titleFromLyrics } from './songtext.js';
import { bookPrompt, bookSchema, parseBookPage, CHORDS_SCHEMA } from './songbook.js';
import { deskewCanvas } from './deskew.js';
import { buildRows } from './ocrlines.js';
import { aiPrompt, extractDirectives, parseAiResult, explainAiError, openaiText, geminiText, filterOpenAiModels, filterGeminiModels, retryWaitSeconds, isQuotaMessage, providerLabel } from './aiparse.js';
import { aiConfig, aiChain } from './settings.js';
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

// Druhá čtečka jen pro polohu slov (řídký režim 11 najde i slova mezi notami). Má vlastní nastavení, aby se
// nepletla s běžným čtením textu.
let sparsePromise = null;
async function getSparseWorker() {
  if (!sparsePromise) {
    sparsePromise = (async () => {
      await loadScript(abs('vendor/tesseract/tesseract.min.js'));
      const worker = await window.Tesseract.createWorker(['ces'], 1, {
        workerPath: abs('vendor/tesseract/worker.min.js'), corePath: abs('vendor/tesseract/core'), langPath: abs('vendor/tesseract/lang'),
        gzip: true, cacheMethod: 'none', workerBlobURL: false,
      });
      await worker.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300', tessedit_pageseg_mode: '11' });
      return worker;
    })().catch((e) => { sparsePromise = null; throw e; });
  }
  return sparsePromise;
}

/** Řádky textu s polohou slabik a řádky akordů z obrázku, souřadnice 0 až 1000 (viz ocrlines.js). */
export async function ocrRows(canvas) {
  const worker = await getSparseWorker();
  const k = Math.min(1, 2200 / Math.max(canvas.width, canvas.height));
  let src = canvas;
  if (k < 1) {
    src = document.createElement('canvas');
    src.width = Math.round(canvas.width * k);
    src.height = Math.round(canvas.height * k);
    src.getContext('2d').drawImage(canvas, 0, 0, src.width, src.height);
  }
  const { data } = await worker.recognize(src, {}, { blocks: true });
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
    words.push({ t: w.text, c: w.confidence, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 });
  }
  return buildRows(words, src.width, src.height);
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

// ---------- AI (ChatGPT / Gemini / Claude, vlastní API klíč) ----------

export { AI_PROMPT, aiPrompt } from './aiparse.js';

function songSchema(style = 'coords') {
  const properties = { title: { type: 'string' }, author: { type: 'string' }, note: { type: 'string' }, ...(style === 'classic' ? {} : { chords: CHORDS_SCHEMA }), text: { type: 'string' } };
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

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
  let delay = null;
  try {
    const j = await res.json();
    msg = j.error?.message || '';
    const ri = (j.error?.details || []).find((d) => /RetryInfo/.test(d['@type'] || ''));
    if (ri?.retryDelay) delay = parseFloat(ri.retryDelay);
  } catch { /* nic */ }
  let status = res.status;
  // Gemini hlásí špatný klíč jako 400, Claude vyčerpaný kredit taky jako 400
  if (status === 400 && provider === 'gemini' && /api key/i.test(msg)) status = 401;
  if (status === 400 && provider === 'anthropic' && /credit balance|billing/i.test(msg)) status = 402;
  const e = new Error(explainAiError(provider, status, msg));
  e.status = status;
  e.provider = provider;
  e.wait = retryWaitSeconds(msg) ?? (isFinite(delay) ? delay : null);
  // Čekání do 2 minut (např. minutový limit zdarma u Gemini) se přečká a zkusí znovu; na delší čekání nebo vyčerpaný kredit se nečeká.
  // Když čekání neznáme a hláška mluví o kvótě, bereme to jako vyčerpanou kvótu.
  e.quota = status === 402 || (status === 429 && (e.wait != null ? e.wait > MAX_WAIT_S : isQuotaMessage(msg)));
  // krátké čekání má smysl zopakovat; vyčerpaný kredit nebo čekání na hodiny ne
  e.retryable = (status === 429 && !e.quota) || status >= 500;
  return e;
}

async function netFetch(url, init, provider) {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    const err = new Error(`${providerLabel(provider)}: spojení se nepovedlo. Zkontroluj internet. Kdyby byl internet v pořádku, služba možná nepovoluje volání přímo z prohlížeče.`);
    err.retryable = true;
    err.provider = provider;
    throw err;
  }
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_WAIT_S = 120; // nejdelší čekání na uvolnění limitu, které se vyplatí přečkat

/** Jedno volání jednoho poskytovatele. `datas` jsou už zmenšené JPEG v base64. */
async function callProvider({ provider, key, model }, datas, { prompt, schema, schemaName, signal }) {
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
  if (provider === 'gemini') {
    const parts = [{ text: prompt }, ...datas.map((d) => ({ inline_data: { mime_type: d.type, data: d.data } }))];
    const url = `${GEMINI}/models/${encodeURIComponent(model)}:generateContent`;
    const call = (gen) => netFetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: 32000, ...gen } }),
    }, provider);
    // nejdřív JSON podle schématu, když ho model nebere, jen „vrať JSON“, nakonec bez omezení
    const variants = [{ responseMimeType: 'application/json', responseJsonSchema: schema }, { responseMimeType: 'application/json' }, {}];
    let res;
    for (const v of variants) {
      res = await call(v);
      if (res.status !== 400) break;
      const msg = await res.clone().json().then((j) => j.error?.message || '').catch(() => '');
      if (/api key/i.test(msg)) break;
    }
    if (!res.ok) throw await readError(res, provider);
    return geminiText(await res.json());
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

// ---------- přepínání mezi AI, když jedné dojde limit ----------

const cooldown = new Map(); // poskytovatel -> do kdy (ms) ho přeskakovat
export const aiUsage = {}; // poskytovatel -> kolik volání skončilo úspěchem (od posledního resetu)
export const resetAiUsage = () => { for (const k of Object.keys(aiUsage)) delete aiUsage[k]; cooldown.clear(); gate.clear(); aiWaiting.until = 0; };

/** Dá se po téhle chybě zkusit jiná AI? (limit, kredit, klíč, model, výpadek, zablokovaný výstup; ne offline.) */
export const canFallback = (e) => !!e && !(e.name === 'AbortError') && (e.fallback === true || [401, 402, 403, 404, 429].includes(e.status) || e.status >= 500);

function coolDownMs(e) {
  const ms = e.wait != null ? e.wait * 1000 : e.status === 429 ? 10 * 60e3 : e.status >= 500 ? 2 * 60e3 : 30 * 60e3;
  return Math.min(Math.max(ms, 60e3), 12 * 3600e3);
}

/**
 * Pošle obrázky AI a vrátí surový text odpovědi. Používá hlavní AI z nastavení; když jí dojde limit nebo kredit
 * (nebo selže klíč, model, služba), přepne na další AI s vloženým klíčem a poznamená si to do `aiUsage`.
 * Při přepnutí vyvolá událost `ai-switch` ({ from, to, reason }).
 */
async function aiCall(canvasOrBlobs, settings, { prompt, schema, schemaName = 'song', signal, maxSide = 2400 } = {}) {
  const chain = aiChain(settings);
  if (!chain.length) {
    const main = aiConfig(settings);
    throw new Error(`Chybí API klíč ${main.provider === 'anthropic' ? 'ke Claude' : main.provider === 'gemini' ? 'ke Gemini' : 'k ChatGPT'} (Nastavení → Rozpoznávání textu z fotek).`);
  }
  const datas = [];
  for (const src of canvasOrBlobs) {
    const b = await toJpeg(src, maxSide);
    datas.push({ type: b.type || 'image/jpeg', data: await blobToBase64(b) });
  }
  const now = Date.now();
  const ready = chain.filter((c) => (cooldown.get(c.provider) || 0) <= now);
  const list = ready.length ? ready : chain; // všem je „zakázáno“: zkusíme je znovu, hlavní první
  const earlier = [];
  for (let i = 0; i < list.length; i++) {
    const cfg = list[i];
    const last = i === list.length - 1;
    try {
      // přetížení služby (5xx) a výpadek sítě se zkouší znovu i u hlavní AI, ať se kvůli chvilkové chybě zbytečně nepřepíná;
      // kvůli limitu (429) se při dostupné záloze nečeká, rovnou se přepne
      const out = await withRetry(() => callProvider(cfg, datas, { prompt, schema, schemaName, signal }), { signal, tries: 4, rateRetry: last, provider: cfg.provider });
      aiUsage[cfg.provider] = (aiUsage[cfg.provider] || 0) + 1;
      return out;
    } catch (e) {
      if (e?.name === 'AbortError' || signal?.aborted) throw e;
      if (last || !canFallback(e)) {
        if (earlier.length) e.message += ` (Předtím: ${earlier.join(' | ')})`;
        throw e;
      }
      const fresh = (cooldown.get(cfg.provider) || 0) <= Date.now(); // souběžné strany by hlásily totéž několikrát
      cooldown.set(cfg.provider, Date.now() + coolDownMs(e));
      earlier.push(e.message);
      const to = list[i + 1].provider;
      if (fresh) { try { window.dispatchEvent(new CustomEvent('ai-switch', { detail: { from: cfg.provider, to, reason: e.message } })); } catch { /* nevadí */ } }
    }
  }
}

// Sdílená pauza: když jedna strana narazí na limit, počkají i ostatní (jinak by se limit hned znovu vyčerpal)
const gate = new Map(); // poskytovatel -> do kdy (ms) se nevolá
/** Co teď aplikace čeká (pro lištu při čtení zpěvníku): { provider, until } */
export const aiWaiting = { provider: '', until: 0 };

async function gateWait(provider, signal) {
  for (;;) {
    const left = (gate.get(provider) || 0) - Date.now();
    if (left <= 0) return;
    aiWaiting.provider = provider;
    aiWaiting.until = gate.get(provider);
    if (signal?.aborted) throw new DOMException('Zrušeno', 'AbortError');
    await new Promise((r) => setTimeout(r, Math.min(left, 500)));
  }
}

/**
 * Zopakuje volání při přetížení služby, výpadku sítě a krátkém limitu (429 s čekáním do 2 minut).
 * Čekání na limit se řídí společnou pauzou (gate), na přetížení (5xx) se čeká 2,5 s, 7 s a 16 s.
 */
async function withRetry(fn, { tries = 4, signal, rateRetry = true, provider = '' } = {}) {
  let fails = 0;
  let rateWaits = 0;
  for (;;) {
    try {
      await gateWait(provider, signal);
      return await fn();
    } catch (e) {
      const rate = e?.status === 429;
      if (signal?.aborted || e?.name === 'AbortError' || !e?.retryable || (rate && !rateRetry)) throw e;
      if (rate) {
        if (++rateWaits > 8) throw e; // limit se pořád vyčerpává: radši to vzdát, než čekat donekonečna
        gate.set(provider, Math.max(gate.get(provider) || 0, Date.now() + Math.min((e.wait ?? 15) + 1, MAX_WAIT_S + 1) * 1000));
      } else {
        if (++fails >= tries) throw e;
        await new Promise((r) => setTimeout(r, [2500, 7000, 16000][fails - 1] ?? 16000));
      }
    }
  }
}

/**
 * Pošle fotky jedné písničky AI a vrátí { title, author, note, text }.
 */
export async function aiRead(canvasOrBlobs, settings, { signal } = {}) {
  const single = canvasOrBlobs.length === 1 && canvasOrBlobs[0] instanceof HTMLCanvasElement ? canvasOrBlobs[0] : null;
  const style = settings.chordStyle === 'classic' || !single ? 'classic' : 'coords';
  const once = async (st) => {
    if (st === 'classic') return parseAiResult(await aiCall(canvasOrBlobs, settings, { prompt: aiPrompt(st), schema: songSchema(st), signal }));
    const work = deskewCanvas(single); // AI i OCR vidí totéž narovnané plátno, aby souhlasily souřadnice
    const [raw, ocr] = await Promise.all([
      aiCall([work], settings, { prompt: aiPrompt(st), schema: songSchema(st), signal }),
      ocrRows(work).catch(() => null),
    ]);
    return parseAiResult(raw, ocr);
  };
  let r = await once(style);
  if (r.geoFailed) {
    // akordy s polohou se nepodařilo spárovat s textem: jednou zkusit čtení, kde AI akordy píše přímo do textu
    try {
      const r2 = await once('classic');
      if (r2.text.trim()) { r2.warnings = [...(r2.warnings || []), 'Akordy podle polohy se nepodařilo spárovat s textem, proto je AI přečetla podruhé bez polohy. Zkontroluj je.']; r = r2; }
    } catch (e) { if (signal?.aborted) throw e; }
  }
  if (!r.text.trim()) throw new Error('AI nevrátila žádný text. Zkus to znovu, případně s lépe nasvícenou fotkou.');
  if (!r.title) r.title = titleFromLyrics(r.text);
  return r;
}

/** Přečte jednu stranu zpěvníku: { kind, contents, songs } nebo { failed, reason }. */
export async function aiReadBookPage(canvas, settings, { signal } = {}) {
  const style = settings.chordStyle === 'classic' ? 'classic' : 'coords';
  const once = async (st) => {
    const opts = { schemaName: 'songbook_page', signal, maxSide: 2600 };
    if (st === 'classic') return parseBookPage(await aiCall([canvas], settings, { ...opts, prompt: bookPrompt(st), schema: bookSchema(st) }));
    const work = deskewCanvas(canvas);
    const [raw, ocr] = await Promise.all([
      aiCall([work], settings, { ...opts, prompt: bookPrompt(st), schema: bookSchema(st) }),
      ocrRows(work).catch(() => null),
    ]);
    return parseBookPage(raw, ocr);
  };
  const r = await once(style);
  if (style === 'coords' && r.songs?.some((x) => x.geoFailed)) {
    try {
      const r2 = await once('classic');
      if (!r2.failed && r2.songs?.length) {
        for (const x of r2.songs) x.unsure = [x.unsure, 'Akordy podle polohy se nepodařilo spárovat, přečteno bez polohy. Zkontroluj akordy.'].filter(Boolean).join(' ');
        return r2;
      }
    } catch (e) { if (signal?.aborted) throw e; }
  }
  return r;
}

/** Načte z účtu OpenAI seznam modelů (zároveň ověří, že klíč funguje a prohlížeč smí volat API). */
export async function listOpenAiModels(key, { signal } = {}) {
  if (!key) throw new Error('Nejdřív vlož API klíč.');
  const res = await netFetch('https://api.openai.com/v1/models', { signal, headers: { authorization: 'Bearer ' + key } }, 'openai');
  if (!res.ok) throw await readError(res, 'openai');
  return filterOpenAiModels((await res.json()).data);
}

/** Načte z účtu Google seznam modelů Gemini (zároveň ověří klíč a to, že prohlížeč smí API volat). */
export async function listGeminiModels(key, { signal } = {}) {
  if (!key) throw new Error('Nejdřív vlož API klíč.');
  const res = await netFetch(`${GEMINI}/models?pageSize=200`, { signal, headers: { 'x-goog-api-key': key } }, 'gemini');
  if (!res.ok) throw await readError(res, 'gemini');
  return filterGeminiModels((await res.json()).models);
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
      // intent „print“ kreslí bez requestAnimationFrame, který prohlížeč v pozadí zastavuje: čtení zpěvníku tak běží i mimo obrazovku
      await page.render({ canvasContext: ctx, viewport: vp, intent: 'print' }).promise;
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
    if (r.via === 'ai') { meta = { title: r.title, author: r.author, note: r.note }; if (r.warnings) warnings.push(...r.warnings); }
    if (r.via === 'ocr') warnings.push('Rozpoznáno offline. U ručně psaných poznámek a drobných akordů bývá potřeba ruční oprava (případně použij AI v Nastavení).');
  } else {
    throw new Error('Tento typ souboru neumím otevřít: ' + (name || type));
  }
  // řádky typu {title: Název} (ChordPro, někdy je napíše i AI) patří do polí, ne do textu
  const dir = extractDirectives(text);
  text = dir.text;
  const title = meta?.title || dir.title || guessTitle(text) || titleFromLyrics(text) || name.replace(/\.[^.]+$/, '');
  return { text, title, artist: meta?.author || dir.author || '', note: meta?.note || dir.note || '', via, warnings };
}
