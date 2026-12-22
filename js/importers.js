// Import písní: TXT / ChordPro, Word (.docx), PDF, fotky (OCR offline nebo AI).
import { layoutToText } from './layout.js';
import { guessTitle } from './songtext.js';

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

// ---------- AI (Anthropic API, vlastní klíč) ----------

export const AI_PROMPT = `Přepiš tuto písničku s akordy do prostého textu.
Pravidla:
- Akordy dej na samostatný řádek přímo nad slabiku, na které se mají zahrát. Zarovnej je mezerami (předpokládej písmo s pevnou šířkou).
- Text dej na řádek pod ně, beze změny, s původní češtinou a diakritikou.
- Akordy přepiš přesně tak, jak jsou napsané (zachovej české H a B, nic netransponuj).
- Odděl sloky prázdným řádkem. Označení částí (Refrén, Sloka…) nech na samostatném řádku.
- Pokud je něco nečitelné, dej ? na to místo.
- Na první řádek napiš název písničky, pokud je vidět.
- Odpověz jen přepisem, bez komentáře a bez blokového formátování.`;

export function checkNetwork(settings) {
  if (!settings.aiWifiOnly) return 'ok';
  const c = navigator.connection;
  if (!c || typeof c.type !== 'string') return 'unknown';
  if (c.type === 'wifi' || c.type === 'ethernet') return 'ok';
  if (c.type === 'unknown') return 'unknown';
  return 'blocked';
}

export async function aiRead(canvasOrBlobs, settings, { signal } = {}) {
  if (!settings.apiKey) throw new Error('Chybí API klíč (Nastavení → AI).');
  const content = [];
  for (const src of canvasOrBlobs) {
    let blob = src;
    if (src instanceof HTMLCanvasElement) {
      const small = document.createElement('canvas');
      const sc = Math.min(1, 1800 / Math.max(src.width, src.height));
      small.width = Math.round(src.width * sc);
      small.height = Math.round(src.height * sc);
      small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
      blob = await canvasToBlob(small, 'image/jpeg', 0.85);
    }
    const data = await blobToBase64(blob);
    content.push({ type: 'image', source: { type: 'base64', media_type: blob.type || 'image/jpeg', data } });
  }
  content.push({ type: 'text', text: AI_PROMPT });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: settings.aiModel || 'claude-sonnet-5-5', max_tokens: 6000, messages: [{ role: 'user', content }] }),
  });
  if (!res.ok) {
    let msg = res.status + '';
    try { msg = (await res.json()).error?.message || msg; } catch { /* nic */ }
    throw new Error('AI: ' + msg);
  }
  const json = await res.json();
  const text = (json.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  return text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```\s*$/i, '').replace(/\s+$/, '') + '\n';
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

export async function readPdf(file, { notation = 'cz', onProgress, settings = {} } = {}) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const parts = [];
  const scanned = [];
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
  }
  parts.sort((a, b) => a.page - b.page);
  return { text: parts.map((p) => p.text.trim()).join('\n\n') + '\n', scannedPages: scanned.length };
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

/** Přečte jeden obrázek (canvas) podle nastavení: offline OCR, nebo AI. */
export async function readCanvas(canvas, { notation = 'cz', onProgress, settings = {} } = {}) {
  if (settings.ocrMode === 'ai') {
    const net = checkNetwork(settings);
    if (net === 'blocked') throw new Error('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.');
    onProgress?.({ status: 'AI čte písničku…', progress: 0.4 });
    return { text: await aiRead([canvas], settings), via: 'ai' };
  }
  onProgress?.({ status: 'Rozpoznávám text (offline)…', progress: 0 });
  const { items, conf } = await ocrCanvas(canvas, { onProgress });
  return { text: layoutToText(items, { notation }), via: 'ocr', conf };
}

/**
 * Hlavní vstup: soubor -> { text, title, via, warnings[] }.
 */
export async function importFile(file, { notation = 'cz', onProgress, settings = {} } = {}) {
  const name = file.name || '';
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = file.type || '';
  const warnings = [];
  let text = '';
  let via = 'text';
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
    if (r.scannedPages) warnings.push(`${r.scannedPages} stránek PDF byly skeny a prošly rozpoznáváním textu.`);
  } else if (type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'bmp', 'gif'].includes(ext)) {
    const canvas = await imageToCanvas(file);
    const r = await readCanvas(canvas, { notation, onProgress, settings });
    text = r.text;
    via = r.via;
    if (r.via === 'ocr') warnings.push('Rozpoznáno offline. U ručně psaných poznámek a drobných akordů bývá potřeba ruční oprava (případně použij AI v Nastavení).');
  } else {
    throw new Error('Tento typ souboru neumím otevřít: ' + (name || type));
  }
  return { text, title: guessTitle(text) || name.replace(/\.[^.]+$/, ''), via, warnings };
}
