// Lišta „probíhá čtení“ nahoře v aplikaci a systémová oznámení. Dlouhé čtení zpěvníku běží na pozadí,
// zatímco aplikaci jde normálně používat.
import { esc } from './render.js';

let bar = null;
let handler = null;

/**
 * Ukáže nebo aktualizuje lištu.
 * state: { kind: 'run' | 'done' | 'stopped' | 'interrupted', text, frac?, buttons?: [{ a, label }] }
 * Křížek (data-a="x") je vždy: u běžícího čtení ruší, jinak lištu zavře.
 */
export function showJobBar(state, onAction) {
  handler = onAction;
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'jobbar';
    bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b) handler?.(b.dataset.a);
    });
    document.body.appendChild(bar);
  }
  document.body.classList.add('has-job');
  const pct = typeof state.frac === 'number' ? Math.max(0, Math.min(100, Math.round(state.frac * 100))) : null;
  // za běhu se jen přepíše text a šířka, ať se tlačítko neztratí pod prstem
  if (bar.dataset.kind === state.kind && state.kind === 'run' && bar.querySelector('.jb-text')) {
    bar.querySelector('.jb-text').textContent = state.text;
    bar.querySelector('.jb-fill').style.width = (pct ?? 3) + '%';
    return;
  }
  bar.dataset.kind = state.kind;
  bar.className = 'jobbar ' + state.kind;
  const btns = (state.buttons || []).map((b) => `<button class="jb-btn" data-a="${esc(b.a)}">${esc(b.label)}</button>`).join('');
  bar.innerHTML = `<i class="jb-fill" style="width:${pct ?? (state.kind === 'run' ? 3 : 100)}%"></i><span class="jb-text">${esc(state.text)}</span>${btns}<button class="jb-x" data-a="x" aria-label="${state.kind === 'run' ? 'Zrušit čtení' : 'Zavřít'}">✕</button>`;
}

export function hideJobBar() {
  bar?.remove();
  bar = null;
  handler = null;
  document.body.classList.remove('has-job');
}

export const jobBarKind = () => bar?.dataset.kind || null;

/** Při spuštění dlouhého čtení (z klepnutí) požádá o povolení oznámení. Když ho nedostane, nic se neděje, bude jen lišta. */
export function askNotifyPermission() {
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  } catch { /* nevadí */ }
}

/** Je aplikace právě na očích? (Když ano, oznámení nepotřebujeme, stačí lišta.) */
const away = () => document.visibilityState !== 'visible';

/** Pošle systémové oznámení, ale jen když uživatel není v aplikaci a oznámení povolil. */
export async function notifyAway(title, body) {
  try {
    if (!away()) return false;
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker?.ready;
    if (!reg) return false;
    await reg.showNotification(title, { body, tag: 'zpevnik-job', icon: new URL('../icons/icon-192.png', import.meta.url).href, badge: new URL('../icons/icon-192.png', import.meta.url).href });
    return true;
  } catch {
    return false;
  }
}
