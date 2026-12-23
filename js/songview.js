// Zobrazení písničky: akordy nad textem, tónina + kapodastr, zjednodušení, hmaty, posun, velikost písma.
import { S, go, back, songById } from './state.js';
import { db } from './db.js';
import { $, $$, toast, openSheet, closeSheet, menuSheet, icon, debounce } from './ui.js';
import { esc, renderSongHTML } from './render.js';
import { parseSong, songKey, allChords, makeChordFormatter } from './songtext.js';
import { parseChord, noteName, preferFlats, mod } from './music.js';
import { planSimplify } from './plan.js';
import { getShapes, diagramSVG } from './shapes.js';
import { saveSettings, DEFAULT_FONT } from './settings.js';
import { moveSong, deleteSong, songNotation } from './library.js';

const V = {}; // stav otevřené písničky

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
// Opožděné uložení nastavení písničky (tónina, kapo). Smazanou písničku nesmí oživit:
// ukládá se jen, pokud je objekt pořád v seznamu (po smazání, obnově nebo vymazání dat už není).
const persistView = debounce(() => {
  const s = V.song;
  if (s && S.songs.includes(s)) db.patchSong(s);
}, 400);

function compute() {
  const song = V.song;
  const st = S.settings;
  V.srcN = songNotation(song);
  V.parsed = parseSong(song.text, V.srcN);
  V.key = songKey(V.parsed, song.key, V.srcN);
  V.stats = allChords(V.parsed);
  if (song.simple) {
    V.plan = planSimplify(V.stats, { allowCapo: st.simplifyCapo, allowTranspose: st.simplifyTranspose, level: st.simplifyLevel });
    V.t = V.plan.t;
    V.c = V.plan.c;
  } else {
    V.plan = null;
    V.t = song.t || 0;
    V.c = song.c || 0;
  }
  V.shift = V.t - V.c;
  V.fmt = makeChordFormatter({ shift: V.shift, srcNotation: V.srcN, outNotation: st.notation, key: V.key, simple: song.simple ? st.simplifyLevel : 0 });
}

const keyName = (k) => (k ? noteName(k.root, preferFlats(k.root, k.minor), S.settings.notation) + (k.minor ? 'm' : '') : '–');
const sign = (n) => (n > 0 ? '+' + n : String(n));

function renderTop() {
  const orig = V.key;
  const sounding = orig ? { root: mod(orig.root + V.t), minor: orig.minor } : null;
  const shapes = orig ? { root: mod(orig.root + V.shift), minor: orig.minor } : null;
  $('#v-key').textContent = keyName(sounding);
  $('#v-key-sub').textContent = V.t ? sign(V.t) : '';
  $('#v-capo').textContent = V.c ? V.c + '.' : '0';
  const bs = $('#b-simple');
  bs.classList.toggle('on', !!V.song.simple);
  bs.setAttribute('aria-pressed', V.song.simple ? 'true' : 'false');
  const parts = [];
  if (!orig) parts.push('Tónina se nedá určit (v textu nejsou akordy).');
  else {
    if (V.song.simple) parts.push('<b>Zjednodušeno</b>');
    if (V.t) parts.push(`Zní v <b>${esc(keyName(sounding))}</b> (původně ${esc(keyName(orig))}, ${sign(V.t)})`);
    if (V.c) parts.push(`kapodastr na <b>${V.c}. pražci</b>, hraješ jako <b>${esc(keyName(shapes))}</b>`);
    if (!V.t && !V.c && !V.song.simple) parts.push(`Původní tónina: <b>${esc(keyName(orig))}</b>`);
    if (V.song.simple && !V.t && !V.c) parts.push('beze změny tóniny a bez kapodastru');
  }
  const changed = V.t || V.c || V.song.simple;
  $('#info').innerHTML = parts.join(' · ') + (changed ? ` <button class="link" id="b-reset">↺ původní</button>` : '');
}

function renderContent() {
  const sc = $('#scroll');
  const y = sc.scrollTop;
  const html = renderSongHTML(V.parsed, V.fmt);
  $('#song').innerHTML = html || '<p class="muted">Tahle písnička je zatím prázdná. Klepni na ⋮ a zvol Upravit.</p>';
  sc.scrollTop = y;
}

function changed() {
  compute();
  renderTop();
  renderContent();
  persistView();
}

function adjust(dt, dc) {
  const song = V.song;
  if (song.simple) { song.t = V.t; song.c = V.c; song.simple = false; } // od zjednodušeného nastavení se jde dál ručně
  song.t = clamp((song.t || 0) + dt, -11, 11);
  song.c = clamp((song.c || 0) + dc, 0, 12);
  changed();
}

function setZoom(px, { save = true } = {}) {
  px = clamp(Math.round(px * 10) / 10, 10, 56);
  S.settings.fontSize = px;
  $('#scroll')?.style.setProperty('--fs', px + 'px');
  updateBadge();
  if (save) saveSettings({ fontSize: px });
}

function updateBadge(active = false) {
  const b = $('#zoom');
  if (!b) return;
  const pct = Math.round((S.settings.fontSize / DEFAULT_FONT) * 100);
  b.textContent = `${pct} %`;
  b.hidden = pct === 100 && !active;
  b.classList.toggle('active', active);
  b.title = 'Klepnutím vrátíš původní velikost písma';
}

// ---------- hmaty ----------
function showChordSheet(name) {
  const ch = parseChord(name, S.settings.notation);
  if (!ch) { toast('Tomuhle akordu nerozumím: ' + name); return; }
  const shapes = getShapes(ch, 6);
  const flats = /^[A-H]b/.test(name) || (S.settings.notation === 'cz' && ch.root === 10);
  const tones = ch.quality.intervals.map((i) => noteName(mod(ch.root + i), flats, S.settings.notation)).join(' – ');
  const kind = (s) => {
    const a = s.analysis;
    if (a.barre && a.barre.full) return 's příčkou (barré)';
    if (a.minFret >= 5) return 'vyšší poloha';
    return 'u hlavy kytary';
  };
  let idx = 0;
  const w = openSheet(`<div class="cs-head"><h2>${esc(name)}</h2><div class="muted">${esc(tones)}</div></div>
    ${shapes.length ? `<div class="cs-diag" id="cs-diag"></div>
    <div class="cs-nav"><button class="icon-btn" id="cs-prev" aria-label="Předchozí poloha">${icon('back')}</button><div id="cs-label" class="cs-label"></div><button class="icon-btn flip" id="cs-next" aria-label="Další poloha">${icon('back')}</button></div>
    <div class="cs-thumbs" id="cs-thumbs"></div>
    <p class="hint">Struny zleva doprava: nejhlubší E … nejvyšší e. ✕ = nehrát, ○ = prázdná struna.${V.c ? ` S kapodastrem na ${V.c}. pražci se pražce počítají od kapodastru.` : ''}</p>`
      : '<p class="sheet-msg">Pro tenhle akord jsem hmat nenašel. Zkus ho v textu zjednodušit.</p>'}`, { cls: 'chord-sheet' });
  if (!shapes.length) return;
  const draw = () => {
    const s = shapes[idx];
    $('#cs-diag', w).innerHTML = diagramSVG(s, { width: 190 });
    $('#cs-label', w).innerHTML = `<b>Poloha ${idx + 1} z ${shapes.length}</b><span>${idx === 0 ? 'nejsnazší · ' : ''}${kind(s)}</span><code>${s.frets.map((f) => (f < 0 ? 'x' : f)).join(' ')}</code>`;
    $$('.th', w).forEach((t, i) => t.classList.toggle('sel', i === idx));
  };
  $('#cs-thumbs', w).innerHTML = shapes.map((s, i) => `<button class="th" data-i="${i}" aria-label="Poloha ${i + 1}">${diagramSVG(s, { width: 56 })}</button>`).join('');
  const step = (d) => { idx = (idx + d + shapes.length) % shapes.length; draw(); };
  $('#cs-prev', w).onclick = () => step(-1);
  $('#cs-next', w).onclick = () => step(1);
  $('#cs-thumbs', w).onclick = (e) => { const b = e.target.closest('.th'); if (b) { idx = Number(b.dataset.i); draw(); } };
  let x0 = null;
  const dg = $('#cs-diag', w);
  dg.addEventListener('pointerdown', (e) => { x0 = e.clientX; });
  dg.addEventListener('pointerup', (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 40) step(e.clientX < x0 ? 1 : -1); x0 = null; });
  draw();
}

// ---------- výběr tóniny ----------
function pickKey() {
  if (!V.key) { toast('Tónina se nedá určit, v písničce nejsou akordy.'); return; }
  const minor = V.key.minor;
  const cells = [];
  for (let d = 0; d < 12; d++) {
    const root = mod(V.key.root + d);
    const t = ((d + 5) % 12) - 5; // −5…+6
    const label = noteName(root, preferFlats(root, minor), S.settings.notation) + (minor ? 'm' : '');
    cells.push(`<button class="keycell ${t === V.t ? 'sel' : ''}" data-t="${t}"><b>${esc(label)}</b><span>${t === 0 ? 'původní' : sign(t)}</span></button>`);
  }
  const w = openSheet(`<h2>Tónina</h2><div class="keygrid">${cells.join('')}</div>`);
  w.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    V.song.simple = false;
    V.song.t = Number(b.dataset.t);
    V.song.c = V.song.c || 0;
    closeSheet(w);
    changed();
  });
}

// ---------- posun, dotyky, wake lock ----------
function startScroll() {
  const el = $('#scroll');
  if (V.playing || !el) return;
  V.playing = true;
  V.pos = el.scrollTop;
  V.last = performance.now();
  $('#b-play').innerHTML = icon('pause');
  $('#b-play').setAttribute('aria-label', 'Zastavit posun');
  const tick = (now) => {
    if (!V.playing) return;
    const dt = Math.min(0.1, (now - V.last) / 1000);
    V.last = now;
    if (!V.touching) {
      if (Math.abs(el.scrollTop - V.pos) > 2) V.pos = el.scrollTop; // ručně posunuto
      V.pos += S.settings.scrollSpeed * dt;
      el.scrollTop = V.pos;
      if (el.scrollTop >= el.scrollHeight - el.clientHeight - 1) { stopScroll(); toast('Konec písničky'); return; }
    }
    V.raf = requestAnimationFrame(tick);
  };
  V.raf = requestAnimationFrame(tick);
}

function stopScroll() {
  V.playing = false;
  cancelAnimationFrame(V.raf);
  const b = $('#b-play');
  if (b) { b.innerHTML = icon('play'); b.setAttribute('aria-label', 'Spustit automatický posun'); }
}

async function acquireLock() {
  if (!S.settings.keepAwake || !('wakeLock' in navigator)) return;
  try { V.lock = await navigator.wakeLock.request('screen'); } catch { /* nic – třeba šetřič baterie */ }
}
const onVisible = () => { if (!document.hidden && S.route?.v === 'song') acquireLock(); };

function attachPinch(el) {
  let d0 = 0;
  let fs0 = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener('touchstart', (e) => {
    V.touching = true;
    if (e.touches.length === 2) { d0 = dist(e.touches); fs0 = S.settings.fontSize; updateBadge(true); }
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && d0) {
      e.preventDefault();
      setZoom(fs0 * (dist(e.touches) / d0), { save: false });
      updateBadge(true);
    }
  }, { passive: false });
  const end = (e) => {
    if (e.touches.length < 2 && d0) { d0 = 0; saveSettings({ fontSize: S.settings.fontSize }); updateBadge(false); }
    if (e.touches.length === 0) { V.touching = false; V.pos = el.scrollTop; }
  };
  el.addEventListener('touchend', end, { passive: true });
  el.addEventListener('touchcancel', end, { passive: true });
  // Ctrl + kolečko (počítač)
  el.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(S.settings.fontSize * (e.deltaY < 0 ? 1.06 : 0.94)); } }, { passive: false });
}

// ---------- hlavní pohled ----------
export function viewSong(route) {
  const song = songById(route.id);
  if (!song) { go({ v: 'library', folder: null }, { replace: true }); return; }
  Object.assign(V, { song, playing: false, touching: false, lastTap: null });
  song.lastOpened = Date.now();
  persistView();
  compute();

  $('#app').innerHTML = `<div class="view song">
    <header class="bar">
      <button class="icon-btn" id="b-back" aria-label="Zpět">${icon('back')}</button>
      <div class="titles"><h1>${esc(song.title)}</h1>${song.artist ? `<div class="sub">${esc(song.artist)}</div>` : ''}</div>
      <button class="icon-btn" id="b-more" aria-label="Další možnosti">${icon('more')}</button>
    </header>
    <div class="controls">
      <div class="grp"><span class="cap">Tónina</span><div class="stepper">
        <button class="sb" data-k="t-" aria-label="Tónina o půltón níž">${icon('minus')}</button>
        <button class="val" id="v-key" aria-label="Vybrat tóninu"></button><small id="v-key-sub"></small>
        <button class="sb" data-k="t+" aria-label="Tónina o půltón výš">${icon('plus')}</button></div></div>
      <div class="grp"><span class="cap">Kapodastr</span><div class="stepper">
        <button class="sb" data-k="c-" aria-label="Kapodastr o pražec níž">${icon('minus')}</button>
        <span class="val" id="v-capo"></span>
        <button class="sb" data-k="c+" aria-label="Kapodastr o pražec výš">${icon('plus')}</button></div></div>
      <button class="btn tog" id="b-simple" aria-pressed="false">Snadné<br><small>hmaty</small></button>
    </div>
    <div class="infoline" id="info"></div>
    ${song.note ? `<div class="noteline" id="note">📝 ${esc(song.note)}</div>` : ''}
    ${song.review ? `<div class="noteline warn" id="review"><span>⚠ Ke kontrole: ${esc(song.review)}</span><button class="btn sm" id="b-reviewed">V pořádku</button></div>` : ''}
    <main class="scroll" id="scroll" style="--fs:${S.settings.fontSize}px"><div class="songtext" id="song"></div></main>
    <footer class="playbar">
      <button class="icon-btn big" id="b-play" aria-label="Spustit automatický posun">${icon('play')}</button>
      <label class="speed"><span>Posun</span><input type="range" id="speed" min="5" max="120" step="5" value="${S.settings.scrollSpeed}" aria-label="Rychlost posunu"></label>
      <button class="icon-btn" id="b-fsm" aria-label="Menší písmo"><b>A</b><small>−</small></button>
      <button class="icon-btn" id="b-fsp" aria-label="Větší písmo"><b>A</b><small>+</small></button>
    </footer>
    <button class="zoom-badge" id="zoom" hidden></button>
  </div>`;
  renderTop();
  renderContent();
  updateBadge();
  acquireLock();
  document.addEventListener('visibilitychange', onVisible);
  S.cleanup = () => {
    stopScroll();
    document.removeEventListener('visibilitychange', onVisible);
    V.lock?.release?.().catch(() => {});
    V.lock = null;
    persistView();
  };

  $('#b-back').onclick = () => back({ v: 'library', folder: song.folderId || null });
  $('#b-more').onclick = async () => {
    const changedView = V.t || V.c || song.simple;
    const items = [
      { id: 'edit', icon: '✏️', label: 'Upravit text a akordy' },
      { id: 'move', icon: '📁', label: 'Přesunout do složky' },
      ...(changedView ? [{ id: 'reset', icon: '↺', label: 'Vrátit původní tóninu' }] : []),
      { id: 'del', icon: '🗑️', label: 'Smazat písničku', danger: true },
    ];
    const a = await menuSheet(song.title, items);
    if (a === 'edit') go({ v: 'edit', id: song.id });
    else if (a === 'move') await moveSong(song);
    else if (a === 'reset') { song.t = 0; song.c = 0; song.simple = false; changed(); }
    else if (a === 'del' && (await deleteSong(song))) back({ v: 'library', folder: song.folderId || null });
  };
  $('.controls').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (b) { const k = b.dataset.k; adjust(k === 't-' ? -1 : k === 't+' ? 1 : 0, k === 'c-' ? -1 : k === 'c+' ? 1 : 0); return; }
    if (e.target.closest('#v-key')) pickKey();
    if (e.target.closest('#b-simple')) {
      song.simple = !song.simple;
      changed();
      if (song.simple) {
        const bits = [];
        if (V.c) bits.push(`kapodastr na ${V.c}. pražci`);
        if (V.t) bits.push(`tónina ${sign(V.t)}`);
        toast(bits.length ? 'Zjednodušeno: ' + bits.join(', ') : 'Zjednodušeno: akordy zjednodušeny, tónina zůstává', 3600);
      }
    }
  });
  $('#info').addEventListener('click', (e) => {
    if (e.target.closest('#b-reset')) { song.t = 0; song.c = 0; song.simple = false; changed(); }
  });

  // dvojklik / dvojité klepnutí na akord -> hmat
  $('#song').addEventListener('click', (e) => {
    const k = e.target.closest('.k[data-chord]');
    if (!k) { V.lastTap = null; return; }
    const now = Date.now();
    if (V.lastTap && V.lastTap.el === k && now - V.lastTap.t < 450) { V.lastTap = null; showChordSheet(k.dataset.chord); }
    else V.lastTap = { el: k, t: now };
  });
  attachPinch($('#scroll'));
  $('#b-reviewed')?.addEventListener('click', async () => {
    song.review = '';
    $('#review')?.remove();
    if (S.songs.includes(song)) await db.patchSong(song);
    toast('Označeno jako zkontrolované');
  });
  $('#zoom').onclick = () => { setZoom(DEFAULT_FONT); toast('Velikost písma vrácena na původní'); };
  $('#b-fsm').onclick = () => setZoom(S.settings.fontSize - 1);
  $('#b-fsp').onclick = () => setZoom(S.settings.fontSize + 1);
  $('#b-play').onclick = () => (V.playing ? stopScroll() : startScroll());
  $('#speed').addEventListener('input', (e) => { S.settings.scrollSpeed = Number(e.target.value); saveSettings({ scrollSpeed: S.settings.scrollSpeed }); });
}
