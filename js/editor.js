// Editor: kontrola a ruční oprava písničky po importu (i úprava hotových písní).
import { S, go, back, songById } from './state.js';
import { db, uid } from './db.js';
import { $, $$, toast, confirmDialog, progressOverlay, selectFolderOptions, icon } from './ui.js';
import { esc, renderSongHTML } from './render.js';
import { parseSong, guessNotation, guessTitle, titleFromLyrics, makeChordFormatter, songKey } from './songtext.js';
import { parseKey, keyToString } from './music.js';
import { imageToCanvas, checkNetwork, rotateCanvas, readCanvas, canvasToBlob } from './importers.js';
import { aiConfig, aiChain } from './settings.js';
import { providerLabel } from './aiparse.js';
import { removeRedInk } from './redink.js';
import { extractDirectives } from './aiparse.js';
import { fillVerseChords, toInline } from './verses.js';

const NOTATION_LABEL = { cz: 'české (H, B)', int: 'mezinárodní (B, Bb)' };

export function viewEditor(route) {
  const isNew = route.id === 'new';
  const existing = isNew ? null : songById(route.id);
  if (!isNew && !existing) { go({ v: 'library', folder: null }, { replace: true }); return; }
  const draft = isNew ? S.draft || { title: '', artist: '', note: '', text: '', folderId: null, files: [], via: 'manual', warnings: [] } : null;
  const data = isNew
    ? { title: draft.title, number: '', artist: draft.artist || '', note: draft.note || '', key: '', mode: 'auto', folderId: draft.folderId, text: draft.text }
    : { title: existing.title, number: existing.number || '', artist: existing.artist || '', note: existing.note || '', key: existing.key || '', mode: existing.srcNotationMode || 'auto', folderId: existing.folderId || null, text: existing.text };
  const images = isNew ? draft.files || [] : [];
  const urls = images.map((f) => URL.createObjectURL(f));
  const rots = images.map(() => 0);
  const live = () => $('#f-text') !== null; // editor je pořád na obrazovce
  let dirty = false;
  let tab = 'text';

  $('#app').innerHTML = `<div class="view editor">
    <header class="bar">
      <button class="icon-btn" id="b-back" aria-label="Zpět">${icon('back')}</button>
      <h1>${isNew ? (draft.via === 'manual' ? 'Nová písnička' : 'Zkontroluj písničku') : 'Upravit písničku'}</h1>
      <button class="btn primary sm" id="b-save">Uložit</button>
    </header>
    <div class="form scroll">
      ${isNew && draft.failed ? `<div class="banner warn">Fotku se nepodařilo přečíst: ${esc(draft.failed)}<br>Otoč ji, pokud je na boku, a dole zvol „Přečíst znovu“ (offline nebo AI), nebo text napiš ručně.</div>` : ''}
      ${isNew && draft.via !== 'manual' ? `<div class="banner">Přečteno automaticky (${draft.via.includes('ocr') ? 'OCR offline' : draft.via === 'ai' ? 'AI' : draft.via}). Projdi text a oprav chyby, hlavně v akordech.${draft.warnings.map((w) => `<br>• ${esc(w)}`).join('')}</div>` : ''}
      ${urls.length ? `<details class="orig" ${draft?.failed ? 'open' : ''}><summary>Původní fotka (${urls.length})</summary>${urls.map((u, i) => `<figure><img id="img-${i}" src="${u}" alt="Původní obrázek písničky"><button class="btn sm" data-rot="${i}">↻ Otočit</button></figure>`).join('')}<label class="setrow"><span class="st"><b>Ignorovat červené psaní</b><small>Smaže z fotky vše červené (ručně dopsané akordy). Náhled ukazuje, co se bude číst.</small></span><input type="checkbox" class="switch" id="f-red" ${S.settings.removeRed ? 'checked' : ''}></label><p class="hint">Je fotka na boku nebo vzhůru nohama? Otoč ji a pak dole zvol „Přečíst znovu“.</p></details>` : ''}
      <label class="lbl">Název<input class="field" id="f-title" type="text" value="${esc(data.title)}" placeholder="Název písničky" autocomplete="off"></label>
      <label class="lbl">Interpret <span class="muted">(nepovinné)</span><input class="field" id="f-artist" type="text" value="${esc(data.artist)}" autocomplete="off"></label>
      ${data.number || existing?.bookId ? `<label class="lbl">Číslo ve zpěvníku <span class="muted">(nepovinné)</span><input class="field" id="f-number" type="text" inputmode="numeric" value="${esc(data.number)}" autocomplete="off"></label>` : ''}
      ${existing?.review ? `<div class="banner warn">Ke kontrole: ${esc(existing.review)}<br>Po uložení se značka odstraní.</div>` : ''}
      <label class="lbl">Poznámka <span class="muted">(nepovinné, např. Capo 2)</span><input class="field" id="f-note" type="text" value="${esc(data.note)}" autocomplete="off"></label>
      <div class="two">
        <label class="lbl">Původní tónina<input class="field" id="f-key" type="text" value="${esc(data.key)}" placeholder="automaticky (např. Am)" autocomplete="off" autocapitalize="characters"></label>
        <label class="lbl">Zápis akordů v textu<select class="field" id="f-mode"><option value="auto">Automaticky</option><option value="cz">${NOTATION_LABEL.cz}</option><option value="int">${NOTATION_LABEL.int}</option></select></label>
      </div>
      <label class="lbl">Složka<select class="field" id="f-folder">${selectFolderOptions(data.folderId)}</select></label>
      <div class="tabs" role="tablist"><button role="tab" class="on" data-tab="text">Text a akordy</button><button role="tab" data-tab="preview">Náhled</button></div>
      <div id="pane-text">
        <textarea id="f-text" class="mono" wrap="off" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" aria-label="Text písničky s akordy"></textarea>
        <p class="hint">Akordy piš buď přímo do textu před slabiku ([Am]ahoj), nebo na samostatný řádek nad text a zarovnej je mezerami.</p>
        <div class="btnrow"><button class="btn" id="b-verses">♪ Akordy z 1. sloky do dalších slok</button></div>
        <p class="hint">Opíše akordy první sloky do ostatních slok (podle řádků a slabik). Hodí se, když má sloka 2, 3… akordy špatně nebo žádné.</p>
        ${images.length ? `<div class="btnrow"><button class="btn" id="b-ocr">Přečíst znovu offline</button><button class="btn" id="b-ai">✨ Přečíst znovu pomocí AI (${providerLabel(aiConfig(S.settings).provider)})</button></div>` : ''}
      </div>
      <div id="pane-preview" hidden><div class="scroll-preview songtext" id="preview" style="--fs:${S.settings.fontSize}px"></div></div>
    </div>
  </div>`;
  $('#f-mode').value = data.mode;
  const ta = $('#f-text');
  ta.value = data.text;

  const mode = () => $('#f-mode').value;
  const notationNow = () => (mode() === 'auto' ? guessNotation(ta.value, S.settings.defaultSrcNotation) : mode());

  const renderPreview = () => {
    const n = notationNow();
    const lines = parseSong(ta.value, n);
    const key = songKey(lines, $('#f-key').value.trim(), n);
    const fmt = makeChordFormatter({ shift: 0, srcNotation: n, outNotation: S.settings.notation, key });
    $('#preview').innerHTML = renderSongHTML(lines, fmt) || '<p class="muted">Zatím tu nic není.</p>';
    const k = key ? keyToString(key, S.settings.notation) : 'nezjištěna';
    $('#preview').insertAdjacentHTML('afterbegin', `<p class="hint">Zápis: ${NOTATION_LABEL[n]} · tónina: ${esc(k)}</p>`);
  };

  const setTab = (t) => {
    tab = t;
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    $('#pane-text').hidden = t !== 'text';
    $('#pane-preview').hidden = t !== 'preview';
    if (t === 'preview') renderPreview();
  };
  $('.tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  $('.form').addEventListener('input', () => { dirty = true; });

  const leave = async () => {
    if (dirty && !(await confirmDialog('Zahodit neuložené změny?', { ok: 'Zahodit', danger: true }))) return;
    urls.forEach((u) => URL.revokeObjectURL(u));
    if (isNew) S.draft = null;
    back({ v: 'library', folder: data.folderId || null });
  };
  $('#b-back').onclick = leave;

  $('#b-save').onclick = async () => {
    const dir = extractDirectives(ta.value);
    const text = dir.text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/, '') + '\n';
    if (!text.trim()) { toast('Písnička je prázdná.'); return; }
    const m = mode();
    const notation = m === 'auto' ? guessNotation(text, S.settings.defaultSrcNotation) : m;
    const keyStr = $('#f-key').value.trim();
    if (keyStr && !parseKey(keyStr, notation)) { toast('Tónině „' + keyStr + '“ nerozumím. Zkus třeba Am, C, F#m, Bb…', 4500); $('#f-key').focus(); return; }
    const title = $('#f-title').value.trim() || dir.title || guessTitle(text) || titleFromLyrics(text) || 'Bez názvu';
    const song = existing || { id: uid(), created: Date.now() };
    Object.assign(song, {
      title,
      artist: $('#f-artist').value.trim() || dir.author,
      note: $('#f-note').value.trim() || dir.note,
      number: $('#f-number') ? $('#f-number').value.trim() : song.number || '',
      review: '',
      key: keyStr,
      srcNotation: notation,
      srcNotationMode: m,
      folderId: $('#f-folder').value || null,
      text,
    });
    song._info = undefined;
    const saved = await db.saveSong(song);
    song.updated = saved.updated;
    if (!existing) S.songs.push(song);
    urls.forEach((u) => URL.revokeObjectURL(u));
    if (isNew) S.draft = null;
    toast('Uloženo');
    dirty = false;
    if (isNew) go({ v: 'song', id: song.id }, { replace: true });
    else back({ v: 'song', id: song.id });
  };

  // otočení fotky a náhled (jen náhled a následné čtení; původní soubor se nemění)
  const useRed = () => $('#f-red')?.checked !== false;
  const canvasFor = async (i, max) => {
    const c = rotateCanvas(await imageToCanvas(images[i], max), rots[i]);
    return useRed() ? removeRedInk(c).canvas : c;
  };
  const renderPhoto = async (i) => {
    try {
      const blob = await canvasToBlob(await canvasFor(i, 1400), 'image/jpeg', 0.8);
      if (!live()) return;
      const img = $('#img-' + i);
      const old = img.src;
      img.src = URL.createObjectURL(blob);
      if (old.startsWith('blob:') && !urls.includes(old)) URL.revokeObjectURL(old);
    } catch (err) { toast('Náhled fotky se nepovedl', 4000); }
  };
  $('.orig')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rot]');
    if (!b) return;
    const i = Number(b.dataset.rot);
    rots[i] = (rots[i] + 90) % 360;
    renderPhoto(i);
  });
  $('#f-red')?.addEventListener('change', () => images.forEach((_, i) => renderPhoto(i)));
  $('.orig')?.addEventListener('toggle', (e) => { if (e.target.open && useRed() && !e.target.dataset.done) { e.target.dataset.done = '1'; images.forEach((_, i) => renderPhoto(i)); } });

  /** Dosadí výsledek čtení: text vždy, název/autora/poznámku jen do prázdných polí. */
  const applyResult = async (r, label) => {
    if (ta.value.trim() && dirty && !(await confirmDialog(`Nahradit současný text výsledkem (${label})?`, { ok: 'Nahradit' }))) return false;
    ta.value = r.text;
    const fill = (id, v) => { const el = $(id); if (v && !el.value.trim()) el.value = v; };
    fill('#f-title', r.title);
    fill('#f-artist', r.author);
    fill('#f-note', r.note);
    dirty = true;
    return true;
  };

  $('#b-verses').addEventListener('click', async () => {
    const inline = toInline(ta.value, notationNow());
    const probe = fillVerseChords(inline, { force: true });
    if (!probe.filled.length) { toast('Nenašel jsem sloky („1. sloka“, „2. sloka“…) s akordy v první z nich.', 5000); return; }
    const soft = fillVerseChords(inline);
    const overwrite = probe.filled.filter((n) => !soft.filled.includes(n));
    if (overwrite.length && !(await confirmDialog(`Akordy ve ${overwrite.length === 1 ? 'sloce' : 'slokách'} ${overwrite.join(', ')} se přepíšou akordy z ${probe.ref}. sloky. Pokračovat?`, { ok: 'Přepsat', danger: true }))) return;
    ta.value = probe.text;
    dirty = true;
    toast(`Akordy z ${probe.ref}. sloky doplněny do: ${probe.filled.join(', ')}.${probe.mismatch.length ? ' Sloky ' + probe.mismatch.join(', ') + ' se liší počtem řádků nebo slabik, zkontroluj je.' : ''}`, 6000);
    if (tab === 'preview') renderPreview();
  });

  $('#b-ocr')?.addEventListener('click', async () => {
    const prog = progressOverlay('Čtu fotku offline');
    try {
      const parts = [];
      for (let i = 0; i < images.length; i++) {
        const r = await readCanvas(await canvasFor(i, 3200), { notation: S.settings.defaultSrcNotation, settings: S.settings, mode: 'offline', removeRed: false, onProgress: (m) => prog.update(m.status || 'Rozpoznávám…', m.progress) });
        parts.push(r.text.trim());
      }
      prog.close();
      if (!live()) return;
      if (await applyResult({ text: parts.join('\n\n') + '\n' }, 'offline')) toast('Hotovo, zkontroluj výsledek');
    } catch (e) {
      prog.close();
      toast(e.message || 'Čtení se nepovedlo', 6000);
    }
  });

  $('#b-ai')?.addEventListener('click', async () => {
    const cfg = aiConfig(S.settings);
    const who = providerLabel((aiChain(S.settings)[0] || cfg).provider);
    if (!aiChain(S.settings).length) { toast(`Nejdřív vlož API klíč k ${who} v Nastavení → Rozpoznávání textu z fotek.`, 5500); return; }
    const net = checkNetwork(S.settings);
    if (net === 'blocked') { toast('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.', 5000); return; }
    if (net === 'unknown' && !(await confirmDialog('Nedokážu ověřit, jestli jsi na Wi-Fi. Pokračovat a poslat fotku do AI?', { ok: 'Pokračovat' }))) return;
    const prog = progressOverlay(`${who} čte písničku`);
    try {
      prog.update('Odesílám fotku…', 0.3);
      const parts = [];
      let meta = { title: '', author: '', note: '' };
      for (let i = 0; i < images.length; i++) {
        const r = await readCanvas(await canvasFor(i, 2000), { settings: S.settings, mode: 'ai', removeRed: false });
        parts.push(r.text.trim());
        meta = { title: meta.title || r.title, author: meta.author || r.author, note: meta.note || r.note };
      }
      prog.close();
      if (!live()) return;
      if (await applyResult({ ...meta, text: parts.join('\n\n') + '\n' }, who)) toast('Hotovo, zkontroluj výsledek');
    } catch (e) {
      prog.close();
      toast(e.message || 'AI se nepovedlo', 7000);
    }
  });
  if (isNew && draft.via === 'manual') setTimeout(() => $('#f-title')?.focus(), 80);
}
