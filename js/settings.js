// Nastavení aplikace (localStorage, s ochranou proti nedostupnosti).
const KEY = 'zpevnik.settings.v1';

export const DEFAULT_FONT = 18;

export const DEFAULTS = {
  theme: 'auto', // auto | light | dark
  notation: 'cz', // zobrazení akordů: cz (H, B) | int (B, Bb)
  defaultSrcNotation: 'cz', // jak číst nejednoznačné „B" při importu
  fontSize: DEFAULT_FONT,
  fullTextSearch: false,
  keepAwake: true,
  scrollSpeed: 30, // px za sekundu
  simplifyCapo: true,
  simplifyTranspose: false,
  simplifyLevel: 1, // 1 = ponechat 7 a m7, 2 = jen základní akordy
  ocrMode: 'offline', // offline | ai
  aiProvider: 'openai', // openai (ChatGPT) | anthropic (Claude)
  openaiKey: '',
  openaiModel: 'gpt-6.2-sol',
  anthropicKey: '',
  anthropicModel: 'claude-sonnet-5-5',
  aiWifiOnly: true,
  bookConcurrency: 3, // kolik stran zpěvníku se čte souběžně
  removeRed: true, // před čtením přebarvit červené ruční psaní na barvu papíru
  sort: 'title', // title | newest | opened
};

let cache = null;

export function loadSettings() {
  if (cache) return cache;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* nic */ }
  // migrace z verze 1.0 (jeden klíč pro Claude)
  if (saved.apiKey && !saved.anthropicKey) saved.anthropicKey = saved.apiKey;
  if (saved.aiModel && !saved.anthropicModel) saved.anthropicModel = saved.aiModel;
  if (saved.apiKey && !saved.aiProvider) saved.aiProvider = 'anthropic'; // kdo už měl klíč ke Claude, nepřijde o něj
  delete saved.apiKey;
  delete saved.aiModel;
  cache = { ...DEFAULTS, ...saved };
  return cache;
}

export function saveSettings(patch) {
  cache = { ...loadSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* nic */ }
  return cache;
}

/** Klíč a model aktuálně zvoleného poskytovatele AI. */
export function aiConfig(s = loadSettings()) {
  return s.aiProvider === 'anthropic'
    ? { provider: 'anthropic', key: s.anthropicKey, model: s.anthropicModel }
    : { provider: 'openai', key: s.openaiKey, model: s.openaiModel };
}

export function applyTheme(settings = loadSettings()) {
  const root = document.documentElement;
  if (settings.theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', settings.theme);
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#14181a' : '#0f766e');
}
