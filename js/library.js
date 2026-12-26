// Knihovna: složky, hledání, filtry, přidání písničky (foto / soubor / text).
import { S, go, back, folderById, folderPath, folderPathName, childFolders, songsIn, countSongsDeep, descendantFolderIds } from './state.js';
import { db, uid } from './db.js';
import { saveSettings } from './settings.js';
import { $, $$, toast, openSheet, closeSheet, confirmDialog, promptDialog, menuSheet, pickFolder, progressOverlay, icon, norm, debounce } from './ui.js';
import { esc } from './render.js';
import { importFile } from './importers.js';
import { openSongbookImport, bookRunning, forgetBooks } from './songbookrun.js';
import { parseSong, songKey, lyricsOnly } from './songtext.js';
import { keyToString } from './music.js';

const lib = { q: '', key: '', review: false };

// ---------- údaje o písničce (s mezipamětí) ----------
export function songNotation(song) { return song.srcNotation || S.settings.defaultSrcNotation; }

function info(song) {
  const sig = (song.text || '').length + ':' + (song.key || '') + ':' + (song.srcNotation || '') + ':' + S.settings.notation;
  if (song._info && song._info.sig === sig) return song._info;
  const n = songNotation(song);
  const parsed = parseSong(song.text, n);
  const key = songKey(parsed, song.key, n);
  song._info = {
    sig,
    keyStr: key ? keyToString(key, S.settings.notation) : '',
    lyrics: null,
    norm: norm(song.title + ' ' + (song.artist || '') + ' ' + (song.number || '') + ' ' + (song.note || '')),
  };
  return song._info;
}
export function songKeyString(song) { return info(song).keyStr; }
function lyricsNorm(song) {
  const i = info(song);
  if (i.lyrics === null) i.lyrics = norm(lyricsOnly(song.text, songNotation(song)));
  return i.lyrics;
}

// ---------- akce nad písničkami a složkami ----------
export async function moveSong(song) {
  const f = await pickFolder({ current: song.folderId || null, title: 'Přesunout do složky' });
  if (f === undefined) return false;
  song.folderId = f;
  await db.patchSong(song);
  toast(f ? 'Přesunuto do „' + folderById(f).name + '“' : 'Přesunuto na hlavní úroveň');
  return true;
}

export async function deleteSong(song) {
  if (!(await confirmDialog(`Smazat písničku „${song.title}“? Nejde to vrátit.`, { ok: 'Smazat', danger: true }))) return false;
  await db.deleteSong(song.id);
  S.songs = S.songs.filter((s) => s.id !== song.id);
  toast('Písnička smazána');
  return true;
}

async function newFolder(parentId) {
  const name = await promptDialog('Nová složka', '', { ok: 'Vytvořit', placeholder: 'Název složky' });
  if (!name) return;
  const f = { id: uid(), name, parentId: parentId || null, created: Date.now() };
  await db.saveFolder(f);
  S.folders.push(f);
  rerender();
}

const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

/** Smaže složku, všechny její podsložky a všechny písničky v nich. */
export async function deleteFolderDeep(f) {
  if (bookRunning()) { toast('Právě se čte zpěvník (lišta nahoře). Počkej na konec, nebo čtení zruš křížkem.', 5000); return false; }
  const ids = descendantFolderIds(f.id);
  const songs = S.songs.filter((s) => ids.has(s.folderId));
  const subs = ids.size - 1;
  const what = [plural(songs.length, 'písnička', 'písničky', 'písniček'), subs ? plural(subs, 'podsložka', 'podsložky', 'podsložek') : ''].filter(Boolean).join(' a ');
  if (!(await confirmDialog(`Smazat složku „${f.name}“ i s celým obsahem (${what})? Nejde to vrátit.`, { ok: 'Smazat vše', danger: true }))) return false;
  if (songs.length >= 10 && !(await confirmDialog(`Opravdu? Smaže se ${plural(songs.length, 'písnička', 'písničky', 'písniček')}. Záloha je v Nastavení → Uložit zálohu.`, { ok: 'Ano, smazat', danger: true }))) return false;
  const books = new Set(songs.map((s) => s.bookId).filter(Boolean));
  for (const s of songs) await db.deleteSong(s.id);
  for (const id of ids) await db.deleteFolder(id);
  S.songs = S.songs.filter((s) => !ids.has(s.folderId));
  S.folders = S.folders.filter((x) => !ids.has(x.id));
  await forgetBooks(books);
  toast(`Složka smazána (${what})`, 3500);
  rerender();
  return true;
}

async function folderMenu(f) {
  const a = await menuSheet(f.name, [
    { id: 'rename', icon: '✏️', label: 'Přejmenovat' },
    { id: 'sub', icon: '📁', label: 'Nová podsložka' },
    { id: 'move', icon: '↪️', label: 'Přesunout složku' },
    { id: 'del', icon: '🗑️', label: 'Smazat složku (obsah zůstane)', danger: true },
    { id: 'delall', icon: '🗑️', label: 'Smazat složku i s písničkami', danger: true },
  ]);
  if (a === 'rename') {
    const name = await promptDialog('Přejmenovat složku', f.name);
    if (name) { f.name = name; await db.saveFolder(f); rerender(); }
  } else if (a === 'sub') await newFolder(f.id);
  else if (a === 'move') {
    const banned = descendantFolderIds(f.id);
    const target = await pickFolder({ current: f.parentId || null, exclude: f.id, title: 'Přesunout složku do…' });
    if (target === undefined || (target && banned.has(target))) return;
    f.parentId = target;
    await db.saveFolder(f);
    rerender();
  } else if (a === 'delall') {
    await deleteFolderDeep(f);
  } else if (a === 'del') {
    const n = countSongsDeep(f.id);
    const msg = n
      ? `Smazat složku „${f.name}“? Písničky (${n}) a podsložky z ní se přesunou o úroveň výš, nic se nemaže.`
      : `Smazat prázdnou složku „${f.name}“?`;
    if (!(await confirmDialog(msg, { ok: 'Smazat složku', danger: true }))) return;
    for (const s of S.songs.filter((x) => x.folderId === f.id)) { s.folderId = f.parentId || null; await db.patchSong(s); }
    for (const c of S.folders.filter((x) => x.parentId === f.id)) { c.parentId = f.parentId || null; await db.saveFolder(c); }
    await db.deleteFolder(f.id);
    S.folders = S.folders.filter((x) => x.id !== f.id);
    rerender();
  }
}

async function songMenu(song) {
  const a = await menuSheet(song.title, [
    { id: 'edit', icon: '✏️', label: 'Upravit' },
    { id: 'move', icon: '📁', label: 'Přesunout do složky' },
    { id: 'del', icon: '🗑️', label: 'Smazat', danger: true },
  ]);
  if (a === 'edit') go({ v: 'edit', id: song.id });
  else if (a === 'move') { if (await moveSong(song)) rerender(); }
  else if (a === 'del') { if (await deleteSong(song)) rerender(); }
}

// ---------- import ----------
const STATUS_CZ = {
  'loading tesseract core': 'Načítám rozpoznávání textu…',
  'initializing tesseract': 'Připravuji rozpoznávání…',
  'loading language traineddata': 'Načítám jazykový model…',
  'initializing api': 'Připravuji rozpoznávání…',
  'recognizing text': 'Rozpoznávám text…',
};

export async function runImport(files, folderId) {
  if (!files.length) return;
  const ctrl = { cancelled: false };
  const prog = progressOverlay('Čtu písničku', { onCancel: () => { ctrl.cancelled = true; prog.update('Rušení…'); } });
  const parts = [];
  const warnings = [];
  let title = '';
  let artist = '';
  const notes = [];
  let via = '';
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const base = i / files.length;
      prog.update(`${files.length > 1 ? `Soubor ${i + 1} z ${files.length}: ` : ''}${f.name || 'fotka'}`, base + 0.02);
      const r = await importFile(f, {
        notation: S.settings.defaultSrcNotation,
        settings: S.settings,
        onProgress: (m) => prog.update(STATUS_CZ[m.status] || m.status, base + ((m.progress ?? 0) * 0.9 + 0.05) / files.length),
      });
      if (ctrl.cancelled) throw new Error('Import zrušen.');
      parts.push(r.text.trim());
      warnings.push(...r.warnings);
      title = title || r.title;
      artist = artist || r.artist || '';
      if (r.note) notes.push(r.note);
      via = r.via;
    }
  } catch (e) {
    prog.close();
    console.error(e);
    toast(e.message || 'Import se nepovedl', 6000);
    // fotku nezahodíme: otevřeme editor s ní, jde ji otočit a zkusit přečíst znovu (offline nebo jinou AI)
    const imgs = files.filter((f) => f.type?.startsWith('image/'));
    if (!ctrl.cancelled && imgs.length === files.length) {
      S.draft = { title: '', artist: '', note: '', text: '', folderId: folderId || null, files: imgs, via: 'manual', failed: e.message || 'Čtení se nepovedlo.', warnings: [] };
      go({ v: 'edit', id: 'new' });
    }
    return;
  }
  prog.close();
  const text = parts.join('\n\n') + '\n';
  if (!text.trim()) { toast('Nepodařilo se v souboru najít žádný text.', 5000); return; }
  S.draft = { title, artist, note: [...new Set(notes)].join('; '), text, folderId: folderId || null, files: files.filter((f) => f.type?.startsWith('image/')), via, warnings: [...new Set(warnings)] };
  go({ v: 'edit', id: 'new' });
}

function pickFiles({ accept, capture, multiple = true }, folderId) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept;
  inp.multiple = multiple;
  if (capture) inp.setAttribute('capture', 'environment');
  inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.addEventListener('change', () => { const files = [...inp.files]; inp.remove(); runImport(files, folderId); });
  inp.addEventListener('cancel', () => inp.remove());
  inp.click();
}

export function openAddMenu(folderId) {
  const w = openSheet(`<h2>Přidat písničku</h2><div class="menu-list">
    <button class="menu-item" data-a="photo"><span class="mi">📷</span><span>Vyfotit písničku</span></button>
    <button class="menu-item" data-a="file"><span class="mi">📄</span><span>Nahrát obrázek, PDF, Word nebo text</span></button>
    <button class="menu-item" data-a="book"><span class="mi">📚</span><span>Celý zpěvník z PDF (víc písniček najednou)</span></button>
    <button class="menu-item" data-a="text"><span class="mi">⌨️</span><span>Napsat nebo vložit text</span></button>
    <button class="menu-item" data-a="folder"><span class="mi">📁</span><span>Nová složka</span></button></div>`);
  w.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    // výběr souboru musí vzniknout přímo z klepnutí, jinak ho prohlížeč zablokuje
    if (a === 'photo') pickFiles({ accept: 'image/*', capture: true }, folderId);
    else if (a === 'book') openSongbookImport(folderId);
    else if (a === 'file') pickFiles({ accept: '.pdf,.docx,.txt,.cho,.chordpro,.crd,.md,image/*,application/pdf' }, folderId);
    closeSheet(w);
    if (a === 'text') { S.draft = { title: '', text: '', folderId: folderId || null, files: [], via: 'manual', warnings: [] }; setTimeout(() => go({ v: 'edit', id: 'new' }), 0); }
    if (a === 'folder') setTimeout(() => newFolder(folderId), 0);
  });
}

// ---------- vykreslení ----------
let currentFolder = null;

function rerender() { if (S.route?.v === 'library') updateList(); }

function snippet(song, words) {
  const raw = lyricsOnly(song.text, songNotation(song)).replace(/\s+/g, ' ');
  const n = norm(raw); // normalizace zachovává délku znaků (diakritika se jen odebere)
  if (n.length !== raw.length) return '';
  let at = -1;
  for (const w of words) { const i = n.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return '';
  const from = Math.max(0, at - 28);
  const to = Math.min(raw.length, at + 60);
  let html = esc(raw.slice(from, to));
  for (const w of words) {
    const re = new RegExp(norm(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const seg = raw.slice(from, to);
    const nseg = norm(seg);
    const marks = [];
    let m;
    while ((m = re.exec(nseg))) marks.push([m.index, m.index + m[0].length]);
    if (marks.length) {
      let out = '';
      let last = 0;
      for (const [a, b] of marks) { out += esc(seg.slice(last, a)) + '<mark>' + esc(seg.slice(a, b)) + '</mark>'; last = b; }
      out += esc(seg.slice(last));
      html = out;
    }
  }
  return (from > 0 ? '…' : '') + html + (to < raw.length ? '…' : '');
}

function sortSongs(list) {
  const s = S.settings.sort;
  const t = (x) => x.title || '';
  if (s === 'newest') return list.sort((a, b) => (b.created || 0) - (a.created || 0));
  if (s === 'opened') return list.sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0) || t(a).localeCompare(t(b), 'cs'));
  if (s === 'note') {
    // podle poznámky: čísla ("č. 2", "10.") podle hodnoty, pak ostatní abecedně, písně bez poznámky na konec
    const key = (x) => {
      const n = (x.note || '').trim();
      const m = /^(?:č(?:íslo|\.)?\s*)?(\d+)/i.exec(n);
      return { n, num: m ? Number(m[1]) : null };
    };
    const cmp = (a, b) => a.localeCompare(b, 'cs', { sensitivity: 'base', numeric: true });
    return list.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (!ka.n !== !kb.n) return ka.n ? -1 : 1;
      if ((ka.num === null) !== (kb.num === null)) return ka.num !== null ? -1 : 1;
      if (ka.num !== null && ka.num !== kb.num) return ka.num - kb.num;
      return cmp(ka.n, kb.n) || cmp(t(a), t(b));
    });
  }
  return list.sort((a, b) => t(a).localeCompare(t(b), 'cs', { sensitivity: 'base' }));
}

function songRow(song, { showPath = false, words = null } = {}) {
  const i = info(song);
  const sub = [song.number ? 'č. ' + song.number : '', S.settings.sort === 'note' ? song.note : '', song.artist, showPath || lib.q ? folderPathName(song.folderId) : ''].filter(Boolean).join(' · ');
  const snip = words && S.settings.fullTextSearch ? snippet(song, words) : '';
  return `<div class="row song" data-song="${esc(song.id)}" tabindex="0">
    <div class="row-main"><div class="row-title">${esc(song.title)}</div>
    ${sub ? `<div class="row-sub">${esc(sub)}</div>` : ''}${snip ? `<div class="row-snip">${snip}</div>` : ''}</div>
    ${song.review ? `<span class="chip warn" title="${esc(song.review)}">⚠</span>` : ''}
    ${i.keyStr ? `<span class="chip key">${esc(i.keyStr)}</span>` : ''}
    <button class="icon-btn" data-more aria-label="Další možnosti">${icon('more')}</button></div>`;
}

// čtení zpěvníku na pozadí ukládá písně za běhu: seznam se obnoví, ať je vidět, co přibylo
window.addEventListener('songs-changed', () => { if (S.route?.v === 'library') updateList(); });

function updateList() {
  const root = $('#list');
  if (!root) return;
  const q = norm(lib.q).trim();
  let html = '';
  let list;
  const words = q ? q.split(/\s+/).filter(Boolean) : null;
  if (words) {
    const fts = S.settings.fullTextSearch;
    list = S.songs.filter((s) => {
      const hay = info(s).norm;
      const hit = words.every((w) => hay.includes(w) || (fts && lyricsNorm(s).includes(w)));
      return hit;
    });
    const folders = S.folders.filter((f) => words.every((w) => norm(f.name).includes(w)));
    for (const f of folders) html += folderRow(f, true);
  } else {
    list = songsIn(currentFolder);
    for (const f of childFolders(currentFolder)) html += folderRow(f);
  }
  if (lib.key) list = list.filter((s) => info(s).keyStr === lib.key);
  const nRev = S.songs.filter((s) => s.review).length;
  if (lib.review && !nRev) lib.review = false;
  if (lib.review) list = list.filter((s) => s.review);
  sortSongs(list);
  for (const s of list) html += songRow(s, { words });
  if (!html) {
    html = words || lib.key
      ? `<div class="empty"><p>Nic jsem nenašel.</p></div>`
      : `<div class="empty"><div class="empty-ico">🎸</div><h2>${currentFolder ? 'Tahle složka je prázdná' : 'Zatím tu nic není'}</h2>
         <p>Vyfoť písničku s akordy, nahraj PDF nebo Word, nebo text vlož ručně.</p>
         <div class="empty-actions"><button class="btn primary" data-empty="photo">📷 Vyfotit</button><button class="btn" data-empty="file">📄 Nahrát soubor</button><button class="btn" data-empty="text">⌨️ Napsat text</button></div></div>`;
  }
  root.innerHTML = html;
  const rv = $('#revf');
  if (rv) { rv.hidden = !nRev; $('span', rv).textContent = `Ke kontrole (${nRev})`; $('input', rv).checked = lib.review; }
  // seznam klíčů pro filtr
  const sel = $('#keyf');
  if (sel) {
    const keys = [...new Set(S.songs.map((s) => info(s).keyStr).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'cs'));
    sel.innerHTML = `<option value="">Všechny tóniny</option>` + keys.map((k) => `<option ${k === lib.key ? 'selected' : ''}>${esc(k)}</option>`).join('');
    sel.hidden = keys.length < 2;
  }
}

function folderRow(f, showPath = false) {
  const n = countSongsDeep(f.id);
  const parent = showPath && f.parentId ? folderPathName(f.parentId) : '';
  return `<div class="row folder" data-folder="${esc(f.id)}" tabindex="0">
    <span class="row-ico">${icon('folder')}</span>
    <div class="row-main"><div class="row-title">${esc(f.name)}</div><div class="row-sub">${parent ? esc(parent) + ' · ' : ''}${n} ${n === 1 ? 'písnička' : n >= 2 && n <= 4 ? 'písničky' : 'písniček'}</div></div>
    <button class="icon-btn" data-more aria-label="Možnosti složky">${icon('more')}</button></div>`;
}

export function viewLibrary(route) {
  currentFolder = route.folder || null;
  if (currentFolder && !folderById(currentFolder)) { go({ v: 'library', folder: null }, { replace: true }); return; }
  const folder = currentFolder ? folderById(currentFolder) : null;
  const path = folderPath(currentFolder);
  const app = $('#app');
  app.innerHTML = `<div class="view library">
    <header class="bar">
      ${folder ? `<button class="icon-btn" id="b-back" aria-label="Zpět">${icon('back')}</button>` : `<span class="logo" aria-hidden="true">♪</span>`}
      <h1>${folder ? esc(folder.name) : 'Zpěvník'}</h1>
      <button class="icon-btn" id="b-settings" aria-label="Nastavení">${icon('gear')}</button>
    </header>
    ${path.length > 1 ? `<nav class="crumbs"><a data-crumb="">Vše</a>${path.map((p, i) => ` › <a data-crumb="${esc(p.id)}" ${i === path.length - 1 ? 'class="cur"' : ''}>${esc(p.name)}</a>`).join('')}</nav>` : ''}
    <div class="searchrow">${icon('search')}<input id="q" type="search" placeholder="Hledat písničku…" value="${esc(lib.q)}" autocomplete="off" enterkeyhint="search"></div>
    <div class="filters">
      <label class="chip toggle"><input type="checkbox" id="fts" ${S.settings.fullTextSearch ? 'checked' : ''}><span>Hledat i v textu</span></label>
      <label class="chip toggle" id="revf" hidden><input type="checkbox"><span>Ke kontrole</span></label>
      <select id="sort" aria-label="Řazení"><option value="title">A–Z</option><option value="newest">Nejnovější</option><option value="opened">Naposledy hrané</option><option value="note">Podle poznámky</option></select>
      <select id="keyf" aria-label="Tónina"></select>
    </div>
    <main id="list" class="list"></main>
    <button class="fab" id="fab" aria-label="Přidat písničku">${icon('plus')}</button>
  </div>`;
  $('#sort').value = S.settings.sort;
  updateList();

  $('#b-settings').onclick = () => go({ v: 'settings' });
  $('#b-back')?.addEventListener('click', () => back({ v: 'library', folder: folder.parentId || null }));
  $('#fab').onclick = () => openAddMenu(currentFolder);
  $('#q').addEventListener('input', debounce((e) => { lib.q = e.target.value; updateList(); }, 120));
  $('#fts').addEventListener('change', (e) => { saveSettings({ fullTextSearch: e.target.checked }); S.settings.fullTextSearch = e.target.checked; updateList(); });
  $('#sort').addEventListener('change', (e) => { saveSettings({ sort: e.target.value }); S.settings.sort = e.target.value; updateList(); });
  $('#revf input').addEventListener('change', (e) => { lib.review = e.target.checked; updateList(); });
  $('#keyf').addEventListener('change', (e) => { lib.key = e.target.value; updateList(); });
  $('.crumbs')?.addEventListener('click', (e) => {
    const a = e.target.closest('[data-crumb]');
    if (a) go({ v: 'library', folder: a.dataset.crumb || null });
  });
  $('#list').addEventListener('click', (e) => {
    const empty = e.target.closest('[data-empty]');
    if (empty) {
      const a = empty.dataset.empty;
      if (a === 'photo') pickFiles({ accept: 'image/*', capture: true }, currentFolder);
      else if (a === 'book') openSongbookImport(currentFolder);
      else if (a === 'file') pickFiles({ accept: '.pdf,.docx,.txt,.cho,.chordpro,.crd,.md,image/*,application/pdf' }, currentFolder);
      else { S.draft = { title: '', text: '', folderId: currentFolder, files: [], via: 'manual', warnings: [] }; go({ v: 'edit', id: 'new' }); }
      return;
    }
    const row = e.target.closest('.row');
    if (!row) return;
    if (row.dataset.song) {
      const song = S.songs.find((s) => s.id === row.dataset.song);
      if (e.target.closest('[data-more]')) songMenu(song);
      else go({ v: 'song', id: song.id });
    } else if (row.dataset.folder) {
      const f = folderById(row.dataset.folder);
      if (e.target.closest('[data-more]')) folderMenu(f);
      else { lib.q = ''; go({ v: 'library', folder: f.id }); }
    }
  });
}
