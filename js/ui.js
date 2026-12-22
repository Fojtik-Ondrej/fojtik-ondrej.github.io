// Drobné stavební prvky rozhraní: hlášky, dialogy, potvrzení, výběr složky, průběh importu.
import { S, childFolders, folderById, beginBack } from './state.js';
import { esc } from './render.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer = null;
export function toast(msg, ms = 2600) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/** Otevře dialog (spodní list). Zavře se klepnutím mimo, tlačítkem Zpět nebo closeSheet(). */
export function openSheet(html, { cls = '', onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'overlay';
  wrap.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  wrap._onClose = onClose;
  S.overlays.push(wrap);
  // záznam v historii (aby dialog zavřelo tlačítko Zpět) až po dokončení předchozího history.back()
  const push = () => history.pushState({ ...(history.state || {}), sheet: S.overlays.length }, '');
  if (S.backPromise) S.backPromise.then(push); else push();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeSheet(wrap); });
  requestAnimationFrame(() => wrap.classList.add('open'));
  return wrap;
}

export function closeSheet(wrap) {
  const i = S.overlays.indexOf(wrap);
  if (i < 0) return;
  S.overlays.splice(i, 1);
  wrap.remove();
  beginBack();
  history.back();
  wrap._onClose?.();
}

export function confirmDialog(message, { ok = 'Ano', cancel = 'Zrušit', danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const w = openSheet(`<p class="sheet-msg">${esc(message)}</p>
      <div class="sheet-actions"><button class="btn" data-a="no">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(ok)}</button></div>`, { cls: 'small', onClose: () => resolve(result) });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      result = b.dataset.a === 'yes';
      closeSheet(w);
    });
  });
}

export function promptDialog(title, value = '', { ok = 'Uložit', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const w = openSheet(`<h2>${esc(title)}</h2>
      <input class="field" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" enterkeyhint="done">
      <div class="sheet-actions"><button class="btn" data-a="no">Zrušit</button><button class="btn primary" data-a="yes">${esc(ok)}</button></div>`, { cls: 'small', onClose: () => resolve(result) });
    const input = $('input', w);
    setTimeout(() => { input.focus(); input.select(); }, 60);
    const done = () => { const v = input.value.trim(); if (v) { result = v; closeSheet(w); } else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'yes') done(); else closeSheet(w);
    });
  });
}

/** Seznam akcí (menu). items: [{id, label, icon?, danger?}] -> Promise<id|null> */
export function menuSheet(title, items) {
  return new Promise((resolve) => {
    let result = null;
    const w = openSheet(`${title ? `<h2>${esc(title)}</h2>` : ''}<div class="menu-list">${items
      .map((it) => `<button class="menu-item ${it.danger ? 'danger' : ''}" data-id="${esc(it.id)}"><span class="mi">${it.icon || ''}</span><span>${esc(it.label)}</span></button>`)
      .join('')}</div>`, { onClose: () => resolve(result) });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) { result = b.dataset.id; closeSheet(w); }
    });
  });
}

/** Výběr složky. Vrací id složky, null = hlavní úroveň (Všechny), undefined = zrušeno. */
export function pickFolder({ current = null, exclude = null, title = 'Vyber složku' } = {}) {
  return new Promise((resolve) => {
    let result;
    const rows = [];
    const walk = (parent, depth) => {
      for (const f of childFolders(parent)) {
        if (f.id === exclude) continue;
        rows.push(`<button class="menu-item ${f.id === current ? 'sel' : ''}" data-id="${esc(f.id)}" style="padding-left:${16 + depth * 20}px"><span class="mi">📁</span><span>${esc(f.name)}</span></button>`);
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    const w = openSheet(`<h2>${esc(title)}</h2><div class="menu-list scroll">
      <button class="menu-item ${current === null ? 'sel' : ''}" data-id=""><span class="mi">🏠</span><span>Bez složky (hlavní úroveň)</span></button>${rows.join('')}</div>`, { onClose: () => resolve(result) });
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) { result = b.dataset.id || null; closeSheet(w); }
    });
  });
}

export function selectFolderOptions(selected, { includeRoot = true } = {}) {
  const out = [];
  if (includeRoot) out.push(`<option value="">Bez složky</option>`);
  const walk = (parent, depth) => {
    for (const f of childFolders(parent)) {
      out.push(`<option value="${esc(f.id)}" ${f.id === selected ? 'selected' : ''}>${'\u00a0\u00a0'.repeat(depth)}${esc(f.name)}</option>`);
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out.join('');
}

/** Překryv s průběhem (import). Vrací { update(text, frac), close() }. */
export function progressOverlay(title, { onCancel } = {}) {
  const el = document.createElement('div');
  el.className = 'overlay open progress';
  el.innerHTML = `<div class="sheet small center"><div class="spinner"></div><h2>${esc(title)}</h2><p class="muted" data-t>Začínám…</p>
    <div class="pbar"><i data-b style="width:5%"></i></div>${onCancel ? '<button class="btn" data-cancel>Zrušit</button>' : ''}</div>`;
  document.body.appendChild(el);
  el.querySelector('[data-cancel]')?.addEventListener('click', () => { onCancel(); });
  return {
    update(text, frac) {
      if (text) el.querySelector('[data-t]').textContent = text;
      if (typeof frac === 'number') el.querySelector('[data-b]').style.width = Math.max(4, Math.min(100, frac * 100)) + '%';
    },
    close() { el.remove(); },
  };
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function icon(name) {
  const p = {
    back: 'M15 5l-7 7 7 7',
    gear: 'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zm8 3.5l-1.9-.7a6.9 6.9 0 00-.6-1.4l.9-1.8-1.7-1.7-1.8.9a6.9 6.9 0 00-1.4-.6L13 4h-2l-.7 1.9c-.5.1-1 .3-1.4.6l-1.8-.9-1.7 1.7.9 1.8c-.3.4-.5.9-.6 1.4L4 11v2l1.9.7c.1.5.3 1 .6 1.4l-.9 1.8 1.7 1.7 1.8-.9c.4.3.9.5 1.4.6L11 20h2l.7-1.9c.5-.1 1-.3 1.4-.6l1.8.9 1.7-1.7-.9-1.8c.3-.4.5-.9.6-1.4L20 13z',
    more: 'M12 6.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 7a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 7a1.5 1.5 0 110-3 1.5 1.5 0 010 3z',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    play: 'M8 5l11 7-11 7z',
    pause: 'M8 5v14M16 5v14',
    search: 'M11 4a7 7 0 105 11.9l4 4M11 4a7 7 0 010 14',
    reset: 'M4 12a8 8 0 112.5 5.8M4 12V6m0 6h6',
    folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
    close: 'M6 6l12 12M18 6L6 18',
  }[name];
  const fill = ['play', 'gear', 'more'].includes(name);
  return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'}><path d="${p}"/></svg>`;
}
