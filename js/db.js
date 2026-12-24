// Úložiště v telefonu (IndexedDB). Když by nebylo dostupné (např. anonymní okno), běží jen v paměti.
const DB_NAME = 'zpevnik';
const DB_VERSION = 2; // 2: přibyl obchod `files` (rozečtené PDF zpěvníku, aby šlo pokračovat po přerušení)

let dbp = null;
let memory = null; // záložní úložiště

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis)) return reject(new Error('IndexedDB není k dispozici'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(() => {
      memory = { songs: new Map(), folders: new Map(), files: new Map() };
      return null;
    });
  }
  return dbp;
}

export const isPersistent = async () => !!(await open());

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function store(name, mode = 'readonly') {
  const db = await open();
  return db ? db.transaction(name, mode).objectStore(name) : null;
}

export const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

async function getAll(name) {
  const s = await store(name);
  if (!s) return [...memory[name].values()];
  return wrap(s.getAll());
}
async function put(name, raw) {
  // pomocné údaje začínající „_" (mezipaměť) se neukládají
  const obj = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('_')));
  const s = await store(name, 'readwrite');
  if (!s) { memory[name].set(obj.id, obj); return obj; }
  await wrap(s.put(obj));
  return obj;
}
async function get(name, id) {
  const s = await store(name);
  if (!s) return memory[name].get(id) || null;
  return (await wrap(s.get(id))) || null;
}
async function del(name, id) {
  const s = await store(name, 'readwrite');
  if (!s) { memory[name].delete(id); return; }
  await wrap(s.delete(id));
}
async function clear(name) {
  const s = await store(name, 'readwrite');
  if (!s) { memory[name].clear(); return; }
  await wrap(s.clear());
}

export const db = {
  songs: () => getAll('songs'),
  folders: () => getAll('folders'),
  saveSong: (song) => put('songs', { ...song, updated: Date.now() }),
  /** ukládání bez změny data úpravy (např. poslední otevření, zvolená tónina) */
  patchSong: (song) => put('songs', song),
  deleteSong: (id) => del('songs', id),
  saveFolder: (f) => put('folders', f),
  deleteFolder: (id) => del('folders', id),
  // rozečtené PDF zpěvníku: { id, file } (File se do IndexedDB ukládá i s názvem)
  saveFile: (id, file) => put('files', { id, file }),
  file: async (id) => (await get('files', id))?.file || null,
  deleteFile: (id) => del('files', id),
  fileIds: async () => (await getAll('files')).map((f) => f.id),

  async exportAll() {
    return { app: 'zpevnik', version: 1, exported: new Date().toISOString(), songs: await getAll('songs'), folders: await getAll('folders') };
  },
  /** Vloží data ze zálohy. Existující položky se stejným ID se přepíšou. */
  async importAll(data) {
    if (!data || data.app !== 'zpevnik' || !Array.isArray(data.songs)) throw new Error('Tohle není záloha Zpěvníku.');
    for (const f of data.folders || []) await put('folders', f);
    for (const s of data.songs) await put('songs', s);
    return { songs: data.songs.length, folders: (data.folders || []).length };
  },
  async wipe() { await clear('songs'); await clear('folders'); await clear('files'); },
};

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* nic */ }
  return false;
}
