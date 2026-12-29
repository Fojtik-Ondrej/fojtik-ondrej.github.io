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
  aiProvider: 'gemini', // hlavní AI: openai (ChatGPT) | anthropic (Claude) | gemini (Google)
  aiFallback: true, // při vyčerpaném limitu přepnout na další AI, která má vložený klíč
  openaiKey: '',
  openaiModel: 'gpt-6.2-sol',
  anthropicKey: '',
  anthropicModel: 'claude-sonnet-5-5',
  geminiKey: '',
  geminiModel: 'gemini-3.8-flash',
  aiWifiOnly: true,
  bookConcurrency: 3, // kolik stran zpěvníku se čte souběžně
  chordStyle: 'coords', // čtení akordů z not: coords (AI vrací i polohu, aplikace ji spáruje) | classic (jen text)
  removeRed: true, // před čtením přebarvit červené ruční psaní na barvu papíru
  sort: 'title', // title | newest | opened | note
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
  // verze 1.8: Gemini jako hlavní AI (jednorázově, jen když má uživatel klíč ke Gemini; jinak by nebylo čím číst)
  if (!saved.migrated18) {
    if (saved.geminiKey) saved.aiProvider = 'gemini';
    saved.migrated18 = true;
  }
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

export const PROVIDER_NAMES = { openai: 'ChatGPT', anthropic: 'Claude', gemini: 'Gemini' };
// v tomhle pořadí se zkouší záložní AI (nejdřív Gemini, protože má bezplatnou úroveň)
const FALLBACK_ORDER = ['gemini', 'openai', 'anthropic'];

/** Klíč a model zadaného poskytovatele AI. */
export function aiConfigFor(provider, s = loadSettings()) {
  if (provider === 'anthropic') return { provider, key: s.anthropicKey || '', model: s.anthropicModel };
  if (provider === 'gemini') return { provider, key: s.geminiKey || '', model: s.geminiModel };
  return { provider: 'openai', key: s.openaiKey || '', model: s.openaiModel };
}

/** Klíč a model hlavního (zvoleného) poskytovatele AI. */
export function aiConfig(s = loadSettings()) {
  return aiConfigFor(PROVIDER_NAMES[s.aiProvider] ? s.aiProvider : 'openai', s);
}

/**
 * Poskytovatelé, kterým se smí fotka poslat, v pořadí použití: hlavní AI a pak (když je záloha zapnutá)
 * ostatní, které mají vložený klíč. Hlavní AI bez klíče se přeskočí.
 */
export function aiChain(s = loadSettings()) {
  const main = aiConfig(s);
  const list = main.key ? [main] : [];
  if (s.aiFallback !== false) {
    for (const p of FALLBACK_ORDER) {
      if (p === main.provider) continue;
      const c = aiConfigFor(p, s);
      if (c.key) list.push(c);
    }
  }
  return list;
}

export function applyTheme(settings = loadSettings()) {
  const root = document.documentElement;
  if (settings.theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', settings.theme);
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#14181a' : '#0f766e');
}
