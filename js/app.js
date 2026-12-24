// Spuštění aplikace: motiv, data, navigace, service worker.
import { S, loadData, onPopState } from './state.js';
import { applyTheme } from './settings.js';
import { isPersistent, requestPersistence } from './db.js';
import { toast } from './ui.js';
import { providerLabel } from './aiparse.js';
import { viewLibrary } from './library.js';
import { viewSong } from './songview.js';
import { viewEditor } from './editor.js';
import { viewSettings } from './settingsview.js';
import { restoreJob } from './songbookrun.js';

const views = { library: viewLibrary, song: viewSong, edit: viewEditor, settings: viewSettings };

S.render = (route) => {
  S.cleanup?.();
  S.cleanup = null;
  (views[route.v] || viewLibrary)(route);
};

async function boot() {
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());
  S.persistent = await isPersistent();
  await loadData();
  requestPersistence();
  window.addEventListener('popstate', onPopState);
  window.addEventListener('error', (e) => console.error(e.error || e.message));
  window.addEventListener('ai-switch', (e) => toast(`${providerLabel(e.detail.from)} teď nejde (limit, kredit nebo chyba), čtu dál přes ${providerLabel(e.detail.to)}.`, 6000));
  window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('Něco se nepovedlo: ' + (e.reason?.message || e.reason), 5000); });

  let st = history.state;
  if (!st || !st.v || st.sheet || (st.v === 'edit' && st.id === 'new')) st = { v: 'library', folder: null, depth: 0 };
  S.route = { ...st };
  history.replaceState(S.route, '');
  S.render(S.route);
  restoreJob().catch((e) => console.warn('Obnova čtení zpěvníku se nepovedla', e));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker se nezaregistroval', e));
  }
  if (!S.persistent) toast('Pozor: tenhle prohlížeč nedovolí ukládat písničky natrvalo.', 6000);
}

boot();
