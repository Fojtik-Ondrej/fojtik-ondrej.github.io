// Společný stav aplikace, navigace (tlačítko Zpět v Androidu funguje) a pomocné funkce pro složky.
import { db } from './db.js';
import { loadSettings } from './settings.js';

export const S = {
  songs: [],
  folders: [],
  settings: loadSettings(),
  route: null,
  draft: null, // rozpracovaná importovaná písnička
  overlays: [], // otevřené dialogy (zavírají se tlačítkem Zpět)
  ignorePop: 0,
  backPromise: null,
  backResolve: null,
  render: null, // doplní app.js
  persistent: true,
};

export async function loadData() {
  S.songs = await db.songs();
  S.folders = await db.folders();
}

export const songById = (id) => S.songs.find((s) => s.id === id);
export const folderById = (id) => S.folders.find((f) => f.id === id);

export function folderPath(id) {
  const path = [];
  let f = id ? folderById(id) : null;
  let guard = 0;
  while (f && guard++ < 50) { path.unshift(f); f = f.parentId ? folderById(f.parentId) : null; }
  return path;
}
export const folderPathName = (id) => folderPath(id).map((f) => f.name).join(' › ');

export const childFolders = (id) => S.folders.filter((f) => (f.parentId || null) === (id || null)).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
export const songsIn = (id) => S.songs.filter((s) => (s.folderId || null) === (id || null));

export function descendantFolderIds(id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of S.folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; }
  }
  return out;
}

export function countSongsDeep(id) {
  const ids = descendantFolderIds(id);
  return S.songs.filter((s) => ids.has(s.folderId)).length;
}

// ---- navigace ----
// Každý dialog přidá záznam do historie, aby ho šlo zavřít tlačítkem Zpět. Zavření dialogu kódem
// proto volá history.back(), které je asynchronní – další navigace musí počkat, až doběhne.
export async function settleHistory() {
  while (S.backPromise) await S.backPromise;
}

/** Zaznamená, že kód právě vyvolal history.back()/go(): další popstate nemá měnit obrazovku. */
export function beginBack() {
  S.ignorePop++;
  if (!S.backPromise) S.backPromise = new Promise((r) => { S.backResolve = r; });
}

export async function go(route, { replace = false } = {}) {
  await settleHistory();
  const n = S.overlays.length;
  if (n) {
    for (const el of S.overlays.splice(0)) el.remove();
    beginBack();
    history.go(-n);
    await settleHistory();
  }
  const depth = replace ? (route.depth ?? S.route?.depth ?? 0) : (S.route?.depth ?? 0) + 1;
  S.route = { ...route, depth };
  if (replace) history.replaceState(S.route, '');
  else history.pushState(S.route, '');
  S.render(S.route);
}

export function back(fallback = { v: 'library', folder: null }) {
  if (S.route && S.route.depth > 0) history.back();
  else go(fallback, { replace: true });
}

export function onPopState(e) {
  if (S.ignorePop > 0) {
    S.ignorePop--;
    if (S.ignorePop === 0) {
      S.backResolve?.();
      S.backPromise = null;
    }
    return;
  }
  if (S.overlays.length) {
    const top = S.overlays.pop();
    top.remove();
    top._onClose?.();
    return;
  }
  const st = e.state && e.state.v ? e.state : { v: 'library', folder: null, depth: 0 };
  S.route = st;
  S.render(st);
}
