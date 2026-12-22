// Editor: kontrola a ruční oprava písničky po importu (i úprava hotových písní).
import { S, go, back, songById } from './state.js';
import { db, uid } from './db.js';
import { $, $$, toast, confirmDialog, progressOverlay, selectFolderOptions, icon } from './ui.js';
import { esc, renderSongHTML } from './render.js';
import { parseSong, detectNotation, guessTitle, makeChordFormatter, songKey } from './songtext.js';
import { parseKey, keyToString } from './music.js';
import { aiRead, imageToCanvas, checkNetwork } from './importers.js';

const NOTATION_LABEL = { cz: 'české (H, B)', int: 'mezinárodní (B, Bb)' };

export function viewEditor(route) {
  const isNew = route.id === 'new';
  const existing = isNew ? null : songById(route.id);
  if (!isNew && !existing) { go({ v: 'library', folder: null }, { replace: true }); return; }
  const draft = isNew ? S.draft || { title: '', text: '', folderId: null, files: [], via: 'manual', warnings: [] } : null;
  const data = isNew
    ? { title: draft.title, artist: '', key: '', mode: 'auto', folderId: draft.folderId, text: draft.text }
    : { title: existing.title, artist: existing.artist || '', key: existing.key || '', mode: existing.srcNotationMode || 'auto', folderId: existing.folderId || null, text: existing.text };
  const images = isNew ? draft.files || [] : [];
  const urls = images.map((f) => URL.createObjectURL(f));
  let dirty = false;
  let tab = 'text';

  $('#app').innerHTML = `<div class="view editor">
    <header class="bar">
      <button class="icon-btn" id="b-back" aria-label="Zpět">${icon('back')}</button>
      <h1>${isNew ? (draft.via === 'manual' ? 'Nová písnička' : 'Zkontroluj písničku') : 'Upravit písničku'}</h1>
      <button class="btn primary sm" id="b-save">Uložit</button>
    </header>
    <div class="form scroll">
      ${isNew && draft.via !== 'manual' ? `<div class="banner">Přečteno automaticky (${draft.via.includes('ocr') ? 'OCR offline' : draft.via === 'ai' ? 'AI' : draft.via}). Projdi text a oprav chyby, hlavně v akordech.${draft.warnings.map((w) => `<br>• ${esc(w)}`).join('')}</div>` : ''}
      ${urls.length ? `<details class="orig"><summary>Původní fotka (${urls.length})</summary>${urls.map((u) => `<img src="${u}" alt="Původní obrázek písničky">`).join('')}</details>` : ''}
      <label class="lbl">Název<input class="field" id="f-title" type="text" value="${esc(data.title)}" placeholder="Název písničky" autocomplete="off"></label>
      <label class="lbl">Interpret <span class="muted">(nepovinné)</span><input class="field" id="f-artist" type="text" value="${esc(data.artist)}" autocomplete="off"></label>
      <div class="two">
        <label class="lbl">Původní tónina<input class="field" id="f-key" type="text" value="${esc(data.key)}" placeholder="automaticky (např. Am)" autocomplete="off" autocapitalize="characters"></label>
        <label class="lbl">Zápis akordů v textu<select class="field" id="f-mode"><option value="auto">Automaticky</option><option value="cz">${NOTATION_LABEL.cz}</option><option value="int">${NOTATION_LABEL.int}</option></select></label>
      </div>
      <label class="lbl">Složka<select class="field" id="f-folder">${selectFolderOptions(data.folderId)}</select></label>
      <div class="tabs" role="tablist"><button role="tab" class="on" data-tab="text">Text a akordy</button><button role="tab" data-tab="preview">Náhled</button></div>
      <div id="pane-text">
        <textarea id="f-text" class="mono" wrap="off" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off" aria-label="Text písničky s akordy"></textarea>
        <p class="hint">Akordy piš na samostatný řádek nad text, přesně nad slabiku. Funguje i zápis [Am] přímo v textu. Pro zarovnání používej mezery.</p>
        ${images.length ? `<button class="btn" id="b-ai">✨ Přečíst znovu pomocí AI</button>` : ''}
      </div>
      <div id="pane-preview" hidden><div class="scroll-preview songtext" id="preview" style="--fs:${S.settings.fontSize}px"></div></div>
    </div>
  </div>`;
  $('#f-mode').value = data.mode;
  const ta = $('#f-text');
  ta.value = data.text;

  const mode = () => $('#f-mode').value;
  const notationNow = () => (mode() === 'auto' ? detectNotation(parseSong(ta.value, 'cz')) || S.settings.defaultSrcNotation : mode());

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
    const text = ta.value.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/, '') + '\n';
    if (!text.trim()) { toast('Písnička je prázdná.'); return; }
    const m = mode();
    const notation = m === 'auto' ? detectNotation(parseSong(text, 'cz')) || S.settings.defaultSrcNotation : m;
    const keyStr = $('#f-key').value.trim();
    if (keyStr && !parseKey(keyStr, notation)) { toast('Tónině „' + keyStr + '“ nerozumím. Zkus třeba Am, C, F#m, Bb…', 4500); $('#f-key').focus(); return; }
    const title = $('#f-title').value.trim() || guessTitle(text) || 'Bez názvu';
    const song = existing || { id: uid(), created: Date.now() };
    Object.assign(song, {
      title,
      artist: $('#f-artist').value.trim(),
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

  $('#b-ai')?.addEventListener('click', async () => {
    if (!S.settings.apiKey) { toast('Nejdřív vlož API klíč v Nastavení → Rozpoznávání.', 5000); return; }
    const net = checkNetwork(S.settings);
    if (net === 'blocked') { toast('AI je povolená jen přes Wi-Fi a telefon teď Wi-Fi nepoužívá.', 5000); return; }
    if (net === 'unknown' && !(await confirmDialog('Nedokážu ověřit, jestli jsi na Wi-Fi. Pokračovat a poslat fotku do AI?', { ok: 'Pokračovat' }))) return;
    const prog = progressOverlay('AI čte písničku');
    try {
      prog.update('Odesílám fotku…', 0.3);
      const canvases = [];
      for (const f of images) canvases.push(await imageToCanvas(f, 2000));
      const text = await aiRead(canvases, S.settings);
      prog.close();
      if (ta.value.trim() && dirty && !(await confirmDialog('Nahradit současný text výsledkem z AI?', { ok: 'Nahradit' }))) return;
      ta.value = text;
      dirty = true;
      toast('Hotovo, zkontroluj výsledek');
    } catch (e) {
      prog.close();
      toast(e.message || 'AI se nepovedlo', 6000);
    }
  });
  if (isNew && draft.via === 'manual') setTimeout(() => $('#f-title')?.focus(), 80);
}
