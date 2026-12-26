// Import celého zpěvníku z PDF: dialog, čtení stran pomocí AI, průběžné ukládání písní do složky.
import { S, go, folderById, folderPathName } from './state.js';
import { db, uid } from './db.js';
import { $, toast, openSheet, closeSheet, confirmDialog, selectFolderOptions } from './ui.js';
import { showJobBar, hideJobBar, jobBarKind, askNotifyPermission, notifyAway } from './jobs.js';
import { esc } from './render.js';
import { openPdfDoc, aiReadBookPage, checkNetwork, aiUsage, resetAiUsage, aiWaiting } from './importers.js';
import { removeRedInk } from './redink.js';
import { aiConfig, aiChain } from './settings.js';
import { providerLabel } from './aiparse.js';
import { BookMerger, parsePageSpec } from './songbook.js';
import { guessNotation, titleFromLyrics } from './songtext.js';

const bookId = (f) => `${f.size}:${f.name || 'zpevnik.pdf'}`;
const PKEY = 'zpevnik.books.v1';

function loadProgress(id) {
  try { return JSON.parse(localStorage.getItem(PKEY) || '{}')[id] || {}; } catch { return {}; }
}
function saveProgress(id, data) {
  try {
    const all = JSON.parse(localStorage.getItem(PKEY) || '{}');
    all[id] = { ...(all[id] || {}), ...data };
    localStorage.setItem(PKEY, JSON.stringify(all));
  } catch { /* bez úložiště to jen nepůjde navázat */ }
}

// ---- stav čtení na pozadí (přežije zavření aplikace, aby šlo pokračovat) ----
const JKEY = 'zpevnik.job.v1';
const loadJob = () => { try { return JSON.parse(localStorage.getItem(JKEY) || 'null'); } catch { return null; } };
const saveJob = (patch) => { try { localStorage.setItem(JKEY, JSON.stringify({ ...(loadJob() || {}), ...patch })); } catch { /* bez úložiště to jen nepůjde obnovit */ } };
const clearJob = () => { try { localStorage.removeItem(JKEY); } catch { /* nic */ } };

/** Běží právě čtení zpěvníku? (nesmí se mazat složky, do kterých se ukládá) */
export const bookRunning = () => !!active;

/** Po smazání všech písní z knihy zapomene její průběh a uložené PDF, ať se dá zpěvník načíst znovu od první strany. */
export async function forgetBooks(ids) {
  for (const id of ids) {
    if (S.songs.some((s) => s.bookId === id)) continue;
    try {
      const all = JSON.parse(localStorage.getItem(PKEY) || '{}');
      delete all[id];
      localStorage.setItem(PKEY, JSON.stringify(all));
    } catch { /* nic */ }
    try { await db.deleteFile(id); } catch { /* nic */ }
  }
}

let active = null; // běžící čtení v téhle stránce: { ctrl }
let lastSummary = null; // podklady pro tlačítko „Souhrn“

const usageText = () => Object.entries(aiUsage).map(([p, n]) => `${providerLabel(p)} ${n}`).join(', ');

const pageList = (pages) => {
  // [1,2,3,7,9,10] -> "1–3, 7, 9–10"
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i + 1 ? `${pages[i]}–${pages[j]}` : j === i + 1 ? `${pages[i]}, ${pages[j]}` : String(pages[i]));
    i = j;
  }
  return out.join(', ');
};

/** Vyvolá výběr PDF (musí běžet přímo z klepnutí) a otevře dialog importu. */
export function openSongbookImport(folderId) {
  if (active) { toast('Zpěvník se právě čte (lišta nahoře). Počkej na konec, nebo čtení zruš křížkem.', 4500); return; }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.pdf,application/pdf';
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { const f = inp.files[0]; inp.remove(); if (f) setTimeout(() => dialog(f, folderId), 0); });
  inp.addEventListener('cancel', () => inp.remove());
  inp.click();
}

async function dialog(file, folderId) {
  const chain = aiChain(S.settings);
  const cfg = chain[0] || aiConfig(S.settings);
  const who = providerLabel(cfg.provider);
  const backup = chain.slice(1).map((c) => providerLabel(c.provider));
  let pdf;
  try {
    pdf = await openPdfDoc(file);
  } catch (e) {
    toast('PDF se nepodařilo otevřít: ' + (e.message || e), 6000);
    return;
  }
  const id = bookId(file);
  const prev = loadProgress(id);
  const baseName = (file.name || 'Zpěvník').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
  const resumeFrom = prev.lastDone && prev.lastDone < pdf.numPages ? prev.lastDone + 1 : 0;
  const w = openSheet(`<h2>Zpěvník z PDF</h2>
    <p class="muted"><b>${esc(file.name || 'zpěvník.pdf')}</b> · ${pdf.numPages} stran</p>
    ${chain.length ? '' : `<div class="banner warn">Chybí API klíč k ${who}. Vlož ho v Nastavení → Rozpoznávání textu z fotek.</div>`}
    <label class="lbl">Uložit do složky<select class="field" id="bk-folder"><option value="__new">Nová složka „${esc(baseName)}“</option>${selectFolderOptions(prev.folderId && folderById(prev.folderId) ? prev.folderId : folderId || null)}</select></label>
    <label class="lbl">Které strany číst<input class="field" id="bk-pages" type="text" value="${resumeFrom ? `${resumeFrom}-${pdf.numPages}` : `1-${pdf.numPages}`}" inputmode="text" autocomplete="off" placeholder="např. 1-30 nebo 5, 9, 12-20"></label>
    ${resumeFrom ? `<p class="hint">Minule import skončil na straně ${prev.lastDone}. Navrhuju pokračovat od strany ${resumeFrom}. Už uložené písně se nezdvojí.</p>` : ''}
    <p class="hint">Čtení běží na pozadí: aplikaci můžeš normálně používat, nahoře je lišta s průběhem a křížkem pro zrušení. Po dokončení přijde oznámení (pokud ho povolíš). Kdyby Android aplikaci mezitím vypnul, příště nabídne pokračování od místa, kde skončila.</p>
    <p class="hint">Každá strana se pošle ${who} jako obrázek a platí se z tvého API kreditu.${backup.length ? ` Když ${who} dojde limit nebo kredit, čtení se samo přepne na: ${backup.join(', ')}.` : ''} Doporučuju nejdřív vyzkoušet pár stran (třeba <b>1-6</b>), zkontrolovat výsledek a teprve potom pustit zbytek.</p>
    <div class="sheet-actions"><button class="btn" data-a="no">Zrušit</button><button class="btn primary" data-a="go" ${chain.length ? '' : 'disabled'}>Spustit čtení</button></div>`, { onClose: () => { if (!started) pdf.destroy(); } });
  let started = false;
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'no') { closeSheet(w); return; }
    askNotifyPermission(); // musí běžet přímo z klepnutí
    const pages = parsePageSpec($('#bk-pages', w).value, pdf.numPages);
    if (!pages) { toast(`Strany nerozumím. Zkus třeba 1-${pdf.numPages}.`, 4000); return; }
    const sel = $('#bk-folder', w).value;
    const net = checkNetwork(S.settings);
    if (net === 'blocked') { toast('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.', 5000); return; }
    started = true;
    hideJobBar(); // výsledek předchozího čtení (lišta) už neplatí
    closeSheet(w);
    await new Promise((r) => setTimeout(r, 120));
    if (net === 'unknown' && !(await confirmDialog('Nedokážu ověřit, jestli jsi na Wi-Fi. Pokračovat a poslat strany do AI?', { ok: 'Pokračovat' }))) { pdf.destroy(); return; }
    let target = sel === '__new' ? null : sel || null;
    if (sel === '__new') {
      target = uid();
      const f = { id: target, name: baseName || 'Zpěvník', parentId: folderId || null, created: Date.now() };
      await db.saveFolder(f);
      S.folders.push(f);
    }
    await runBook({ file, pdf, pages, folderId: target });
  });
}

const FATAL = (e) => [401, 402, 403, 404].includes(e?.status) || e?.quota === true || /Chybí API klíč/.test(e?.message || '');

function barText(done, total, saved) {
  const pct = Math.round((done / Math.max(1, total)) * 100);
  return `Čtu zpěvník: ${done} z ${total} stran (${pct} %) · ${saved} písní`;
}

async function runBook({ file, pdf, pages, folderId }) {
  const id = bookId(file);
  const stored = loadProgress(id);
  const merger = new BookMerger({ toc: stored.toc || {} });
  const ctrl = { cancelled: false, userCancelled: false, fatal: null, abort: new AbortController(), finished: false };
  active = { ctrl };
  const jobName = (file.name || 'zpěvník.pdf').replace(/\.pdf$/i, '');
  try { await db.saveFile(id, file); } catch { /* bez uloženého PDF se po přerušení vybere znovu */ }
  saveJob({ id, name: jobName, status: 'running', folderId: folderId || null, pages, total: pages.length, lastDone: stored.lastDone || 0, saved: 0, message: '', at: Date.now() });
  resetAiUsage();

  const results = new Map(); // index -> { result | error }
  const saved = []; // záznamy uložených písní
  const recOf = new Map(); // píseň z BookMerger -> záznam
  const titleOf = new Map(); // id písně -> název, jak jsme ho uložili (poznáme tak, že ho mezitím uživatel změnil)
  const existing = new Map(S.songs.filter((s) => s.bookId === id && s.number).map((s) => [s.number, s]));
  let skipped = 0;
  let nextCommit = 0;
  let cursor = 0;
  let failStreak = 0;
  const t0 = Date.now();
  const settings = S.settings;

  const onBar = async (a) => {
    if (a !== 'x' || ctrl.userCancelled || ctrl.finished) return;
    if (!(await confirmDialog('Zrušit čtení zpěvníku? Už uložené písně zůstanou.', { ok: 'Zrušit čtení', cancel: 'Pokračovat', danger: true }))) return;
    if (ctrl.finished) return;
    ctrl.userCancelled = true;
    ctrl.cancelled = true;
    ctrl.abort.abort();
    showJobBar({ kind: 'run', text: 'Ruším čtení…', frac: nextCommit / pages.length }, onBar);
  };

  const status = () => {
    const done = nextCommit;
    const el = (Date.now() - t0) / 1000;
    const left = done >= 2 ? Math.round(((el / done) * (pages.length - done)) / 60) : null;
    if (ctrl.userCancelled) return;
    const wait = Math.ceil((aiWaiting.until - Date.now()) / 1000);
    if (wait > 0) {
      showJobBar({ kind: 'run', text: `Čekám na limit ${providerLabel(aiWaiting.provider)} (ještě ${wait} s), pak pokračuji · ${done} z ${pages.length} stran`, frac: done / pages.length }, onBar);
      return;
    }
    showJobBar({ kind: 'run', text: `${barText(done, pages.length, saved.length)}${left !== null && left >= 1 ? ` · ~${left} min` : ''}${Object.keys(aiUsage).length > 1 ? ` · ${usageText()}` : ''}`, frac: done / pages.length }, onBar);
  };
  showJobBar({ kind: 'run', text: 'Čtu zpěvník: začínám…', frac: 0 }, onBar);
  const ticker = setInterval(status, 1000); // odpočet při čekání na limit

  // displej zůstane svítit jen když je aplikace vidět; po návratu se zámek znovu vyžádá
  let wake = null;
  const takeWake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* nevadí */ } };
  const onVis = () => { if (document.visibilityState === 'visible' && !ctrl.finished) takeWake(); };
  document.addEventListener('visibilitychange', onVis);
  await takeWake();

  const commit = async (list) => {
    for (const s of list) {
      const title = s.title || titleFromLyrics(s.text) || 'Bez názvu';
      const review = s.review.join(' ');
      const old = s.number ? existing.get(s.number) : null;
      if (old && !old.review) { skipped++; continue; } // už uloženo a zkontrolováno: nepřepisovat
      const rec = old || { id: uid(), created: Date.now() };
      Object.assign(rec, {
        title, artist: s.author || '', note: s.note || '', key: '', text: s.text,
        srcNotation: guessNotation(s.text, settings.defaultSrcNotation), srcNotationMode: 'auto',
        // složku mezitím mohl uživatel smazat: písně pak skončí v hlavní knihovně
        folderId: old ? old.folderId : (folderId && folderById(folderId) ? folderId : null), number: s.number || '', bookId: id, review,
      });
      rec._info = undefined;
      const savedRec = await db.saveSong(rec);
      rec.updated = savedRec.updated;
      if (!old) S.songs.push(rec); // `existing` je záměrně jen stav před spuštěním, aby se opakované číslo ve zpěvníku neztratilo
      recOf.set(s, rec);
      titleOf.set(rec.id, title);
      saved.push(rec);
    }
    if (list.length) window.dispatchEvent(new Event('songs-changed'));
  };

  let chain = Promise.resolve();
  const drain = () => (chain = chain.then(async () => {
    while (results.has(nextCommit)) {
      const r = results.get(nextCommit);
      results.delete(nextCommit);
      await commit(merger.addPage(pages[nextCommit], r.result || null, r.error));
      nextCommit++;
      saveProgress(id, { lastDone: pages[nextCommit - 1], toc: merger.toc, folderId, name: file.name });
      saveJob({ lastDone: pages[nextCommit - 1], saved: saved.length });
      status();
    }
  }));

  const worker = async () => {
    while (!ctrl.cancelled) {
      const i = cursor++;
      if (i >= pages.length) return;
      try {
        let canvas = await pdf.render(pages[i]);
        if (settings.removeRed !== false) canvas = removeRedInk(canvas).canvas;
        const result = await aiReadBookPage(canvas, settings, { signal: ctrl.abort.signal });
        results.set(i, { result });
        failStreak = result.failed ? failStreak + 1 : 0;
      } catch (e) {
        if (ctrl.cancelled || e?.name === 'AbortError') return;
        results.set(i, { error: e.message || String(e) });
        failStreak++;
        if (FATAL(e)) { ctrl.fatal = e; ctrl.cancelled = true; ctrl.abort.abort(); return; }
      }
      if (failStreak >= 4) { ctrl.fatal = new Error('Čtení několika stran po sobě selhalo, import jsem zastavil. ' + (results.get(i)?.error || '')); ctrl.cancelled = true; ctrl.abort.abort(); return; }
      await drain();
    }
  };

  let crash = null;
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(5, settings.bookConcurrency || 3)) }, worker));
    await drain();
    await commit(merger.finish()); // rozpracovaná píseň se při zrušení uloží s poznámkou ke kontrole
    // názvy, které se podařilo doplnit až díky obsahu nalezenému později (jen u písní, které uživatel mezitím neupravil)
    for (const s of merger.retitle()) {
      const rec = recOf.get(s);
      if (!rec || !s.title) continue;
      const cur = S.songs.find((x) => x.id === rec.id);
      if (!cur || cur.title !== titleOf.get(rec.id)) continue;
      cur.title = s.title;
      cur.review = s.review.join(' ');
      cur._info = undefined;
      await db.saveSong(cur);
    }
    saveProgress(id, { toc: merger.toc });
    window.dispatchEvent(new Event('songs-changed'));
  } catch (e) {
    console.error(e);
    crash = e;
  }
  ctrl.finished = true;
  clearInterval(ticker);
  active = null;
  document.removeEventListener('visibilitychange', onVis);
  try { await wake?.release(); } catch { /* nevadí */ }
  pdf.destroy();
  finishRun({ file, pages, saved, skipped, merger, ctrl, crash, folderId, nextCommit, id, jobName });
}

/** Po skončení čtení: lišta s výsledkem, oznámení, úklid uloženého PDF. */
function finishRun(info) {
  const { pages, saved, merger, ctrl, crash, nextCommit, id, jobName } = info;
  lastSummary = info;
  const review = saved.filter((r) => r.review).length;
  const failed = merger.failedPages.length;
  const stopped = !!(ctrl.fatal || crash || (ctrl.cancelled && !ctrl.userCancelled));
  const lastDone = nextCommit ? pages[nextCommit - 1] : 0;
  const onBar = (a) => barAction(a, info);
  if (ctrl.userCancelled) {
    clearJob();
    db.deleteFile(id).catch(() => {});
    showJobBar({ kind: 'done', text: `Čtení zrušeno. Uloženo písní: ${saved.length}.`, buttons: [{ a: 'show', label: 'Souhrn' }] }, onBar);
    window.dispatchEvent(new Event('songs-changed'));
    return;
  }
  if (stopped) {
    const reason = String(ctrl.fatal?.message || crash?.message || 'Čtení se zastavilo.');
    saveJob({ status: 'stopped', lastDone: lastDone || loadJob()?.lastDone || 0, saved: saved.length, message: reason.slice(0, 300) });
    showJobBar({ kind: 'stopped', text: `Čtení zastaveno${lastDone ? ` na straně ${lastDone}` : ''}. Uloženo písní: ${saved.length}.`, buttons: [{ a: 'show', label: 'Souhrn' }, { a: 'resume', label: 'Pokračovat' }] }, onBar);
    notifyAway('Čtení zpěvníku se zastavilo', `${reason.slice(0, 140)} Uloženo písní: ${saved.length}.`);
  } else {
    clearJob();
    db.deleteFile(id).catch(() => {});
    const bits = [`uloženo písní: ${saved.length}`];
    if (review) bits.push(`${review} ke kontrole`);
    if (failed) bits.push(`nepovedených stran: ${failed}`);
    showJobBar({ kind: 'done', text: `Zpěvník „${jobName}“ je přečtený: ${bits.join(', ')}.`, buttons: [{ a: 'show', label: 'Souhrn' }] }, onBar);
    notifyAway('Zpěvník je přečtený', `${jobName}: ${bits.join(', ')}.`);
  }
  window.dispatchEvent(new Event('songs-changed'));
}

function barAction(a, info) {
  if (a === 'show') summary(info);
  else if (a === 'resume') resumeJob();
  else if (a === 'x') dismissBar();
}

function dismissBar() {
  const j = loadJob();
  hideJobBar();
  if (j?.id) db.deleteFile(j.id).catch(() => {});
  clearJob();
}

/** Po spuštění aplikace: ukáže lištu s nabídkou pokračování, když předchozí čtení nedoběhlo. */
export async function restoreJob() {
  const j = loadJob();
  try { // úklid PDF, ke kterým už žádné čtení nepatří
    for (const fid of await db.fileIds()) if (!j || fid !== j.id) await db.deleteFile(fid);
  } catch { /* nevadí */ }
  if (!j || active) return;
  if (j.status === 'running') { j.status = 'interrupted'; saveJob({ status: 'interrupted' }); }
  const left = (j.pages || []).filter((p) => p > (j.lastDone || 0)).length;
  const onBar = (a) => (a === 'x' ? dismissBar() : a === 'resume' ? resumeJob() : null);
  if (j.status === 'interrupted') {
    showJobBar({ kind: 'interrupted', text: `Čtení zpěvníku „${j.name}“ se přerušilo${j.lastDone ? ` na straně ${j.lastDone}` : ''}. Zbývá stran: ${left}.`, buttons: [{ a: 'resume', label: 'Pokračovat' }] }, onBar);
  } else if (j.status === 'stopped') {
    showJobBar({ kind: 'stopped', text: `Čtení zpěvníku „${j.name}“ je zastavené${j.lastDone ? ` (strana ${j.lastDone})` : ''}. Zbývá stran: ${left}.`, buttons: [{ a: 'resume', label: 'Pokračovat' }] }, onBar);
  }
}

/** Naváže na přerušené čtení: vezme uložené PDF a přečte jen strany za poslední dokončenou. */
async function resumeJob() {
  const j = loadJob();
  if (!j) { hideJobBar(); return; }
  if (active) return;
  const remaining = (j.pages || []).filter((p) => p > (j.lastDone || 0));
  if (!remaining.length) { toast('Všechny strany už jsou přečtené.'); dismissBar(); return; }
  if (!aiChain(S.settings).length) { toast('Chybí API klíč. Vlož ho v Nastavení → Rozpoznávání textu z fotek.', 5000); return; }
  const net = checkNetwork(S.settings);
  if (net === 'blocked') { toast('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.', 5000); return; }
  if (net === 'unknown' && !(await confirmDialog('Nedokážu ověřit, jestli jsi na Wi-Fi. Pokračovat a poslat strany do AI?', { ok: 'Pokračovat' }))) return;
  let file = null;
  try { file = await db.file(j.id); } catch { /* nic */ }
  if (!file) {
    toast('PDF už v telefonu není. Vyber ho znovu, navrhnu pokračování od další strany.', 5500);
    hideJobBar();
    openSongbookImport(j.folderId || null);
    return;
  }
  let pdf;
  try { pdf = await openPdfDoc(file); } catch (e) { toast('PDF se nepodařilo otevřít: ' + (e.message || e), 5000); return; }
  askNotifyPermission();
  await runBook({ file, pdf, pages: remaining, folderId: j.folderId && folderById(j.folderId) ? j.folderId : null });
}

function summary({ file, pages, saved, skipped, merger, ctrl, crash, folderId, nextCommit, id }) {
  const review = saved.filter((r) => r.review).length;
  const failed = merger.failedPages.map((f) => f.page);
  const found = saved.map((r) => r.number).filter(Boolean);
  const missing = Object.keys(merger.toc).length ? merger.missing([...found, ...S.songs.filter((s) => s.bookId === id).map((s) => s.number)]) : [];
  const stopped = ctrl.fatal || crash || ctrl.cancelled;
  const lastDone = nextCommit ? pages[nextCommit - 1] : 0;
  const lines = [];
  lines.push(`<p><b>Uloženo písní: ${saved.length}</b>${folderId ? ` do složky „${esc(folderById(folderId)?.name || '')}“` : ''}.${skipped ? ` Přeskočeno už uložených: ${skipped}.` : ''}</p>`);
  if (Object.keys(aiUsage).length > 1) lines.push(`<p>Čteno přes: ${esc(usageText())} (stran).</p>`);
  if (review) lines.push(`<p>⚠ Ke kontrole: <b>${review}</b>. V seznamu mají značku a v písničce důvod. Zapni filtr „Ke kontrole“.</p>`);
  if (failed.length) lines.push(`<p>Nepovedené strany: <b>${pageList(failed)}</b>. Zkus je přečíst znovu.</p>`);
  if (missing.length) lines.push(`<p>V obsahu jsou, ale nenašly se: <b>${pageList(missing.map(Number))}</b></p>`);
  if (stopped) lines.push(`<div class="banner warn">${esc(ctrl.fatal?.message || crash?.message || 'Import byl přerušen.')}${lastDone ? ` Naposledy dokončená strana: ${lastDone}. Příště navrhnu pokračování od další.` : ''}</div>`);
  if (!saved.length && !stopped && !failed.length) lines.push('<p>Na těchto stranách jsem nenašel žádné písně.</p>');
  const w = openSheet(`<h2>${stopped ? 'Import zastaven' : 'Hotovo'}</h2>${lines.join('')}
    <div class="sheet-actions">${failed.length ? '<button class="btn" data-a="retry">Zkusit nepovedené</button>' : ''}<button class="btn" data-a="close">Zavřít</button>${folderId ? '<button class="btn primary" data-a="open">Otevřít složku</button>' : ''}</div>`);
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    closeSheet(w);
    if (b.dataset.a === 'open') setTimeout(() => go({ v: 'library', folder: folderId }), 0);
    if (b.dataset.a === 'retry') {
      hideJobBar();
      await new Promise((r) => setTimeout(r, 150));
      let pdf;
      try { pdf = await openPdfDoc(file); } catch { toast('PDF se nepodařilo znovu otevřít, vyber ho prosím znovu.', 5000); return; }
      await runBook({ file, pdf, pages: failed, folderId });
    }
  });
}
