// AI: prompt, rozbor odpovědi a srozumitelné chyby. Bez závislostí na prohlížeči (běží i v Node – testy).

export const AI_PROMPT = `Na fotce nebo skenu je písnička s akordy. Stránka může být otočená a může obsahovat i notovou osnovu. Vytáhni z ní jen to, co potřebuje kytarista při zpěvu, a vrať to jako JSON.

Vrať přesně jeden objekt a nic dalšího (bez komentáře, bez značek \`\`\`):
{"title": "", "author": "", "note": "", "text": ""}

title: Název písničky. Bývá napsaný nejvýraznějším (největším) písmem nahoře. Když ho nepoznáš, dej "".
author: Autor nebo interpret, jen pokud je na stránce uvedený. Nic nehledej na internetu a nic si nedomýšlej, jinak "".
note: Údaje o kapodastru, ladění nebo tempu, pokud jsou na stránce (např. "Capo 2"). Jinak "". Kapodastr nikdy nezapočítávej do akordů.
text: Samotná písnička, řádky odděluj znakem nového řádku.

Pravidla pro text:
- Přepiš jen vytištěný text a vytištěné akordy. Notové osnovy, noty, taktové čáry, tabulatury, číslování taktů a obrázky vynech. Akordové značky nad osnovou a slova pod notami použij.
- Ručně dopsané věci (poznámky, dopsané nebo přepsané akordy, škrtance, podtržení) úplně ignoruj. Výjimka: pokud je celá stránka psaná rukou, přepiš ji celou.
- Akordy dej na samostatný řádek přímo nad slabiku, nad kterou stojí na stránce. První znak akordu musí být přesně nad prvním znakem té slabiky. Zarovnej je mezerami, jako by písmo mělo pevnou šířku.
- Pod řádek akordů patří řádek textu. Text piš s původní češtinou a diakritikou.
- Akordy přepiš přesně, jak jsou napsané (třeba Bmi, D/F#, (D), H, B). Nic netransponuj a nic nepřepisuj do jiného zápisu.
- V notovém zápisu bývají slova rozdělená na slabiky pomlčkami (např. "Pa - ne"). Spoj je do celých slov ("Pane").
- Je-li část označená jako opakovaná (repetice |: :|, 1. a 2. závorka, D.C., "x2"), napiš ji jen jednou, bez značek opakování. Co je na stránce vypsané víckrát celé, přepiš tolikrát, kolikrát to tam je.
- Názvy částí (Sloka, Refrén, Předehra, Mezihra, Bridge…) napiš na samostatný řádek. Mezi části dej prázdný řádek.
- Co je nečitelné, nahraď znakem ?.
- Do textu nepiš název ani autora, ty patří jen do polí title a author.`;

/** Najde v odpovědi JSON a vrátí { title, author, note, text } (vždy samé řetězce). */
export function parseAiResult(raw) {
  let s = String(raw ?? '').trim();
  s = s.replace(/^```[a-z]*\s*/i, '').replace(/\s*```\s*$/i, '');
  let obj = null;
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { obj = JSON.parse(s.slice(a, b + 1)); } catch { obj = null; }
  }
  if (!obj && a >= 0) obj = lenient(s.slice(a)); // uříznutá nebo mírně porušená odpověď
  if (!obj || typeof obj.text !== 'string' || !obj.text.trim()) {
    // AI neposlala JSON: bereme celou odpověď jako text písničky
    return { title: '', author: '', note: '', text: tidyText(s), plain: true };
  }
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  return { title: str(obj.title), author: str(obj.author ?? obj.artist), note: str(obj.note), text: tidyText(obj.text) };
}

function lenient(s) {
  const out = {};
  for (const k of ['title', 'author', 'note', 'text']) {
    const m = new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)', 's').exec(s);
    if (!m) continue;
    let v = m[1];
    if (v.endsWith('\\')) v = v.slice(0, -1);
    try { out[k] = JSON.parse('"' + v + '"'); } catch { out[k] = v.replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
  }
  return out.text ? out : null;
}

function tidyText(t) {
  return String(t).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').replace(/\s+$/, '') + '\n';
}

/** Srozumitelná česká hláška k chybě z API. */
export function explainAiError(provider, status, message = '') {
  const name = provider === 'anthropic' ? 'Claude' : 'ChatGPT';
  const m = String(message || '');
  if (status === 401) return `${name}: klíč nebyl přijat. Zkontroluj, že je zkopírovaný celý a bez mezer.`;
  if (status === 403) return `${name}: přístup odmítnut (${m || '403'}). Klíč nemá právo tento model použít.`;
  if (status === 404 || (/model/i.test(m) && /(not found|does not exist|access)/i.test(m))) return `${name}: tenhle model neexistuje nebo k němu nemáš přístup. V Nastavení zkus „Načíst seznam modelů“ a vyber jiný. (${m})`;
  if (status === 429) return `${name}: vyčerpaný limit nebo kredit. U ChatGPT zkontroluj, že máš na platform.openai.com dobitý kredit. (${m})`;
  if (status >= 500) return `${name}: služba má právě potíže (${status}). Zkus to za chvíli.`;
  return `${name}: ${m || 'chyba ' + status}`;
}

/** Z odpovědi OpenAI (chat/completions) vybere text. */
export function openaiText(json) {
  const ch = json?.choices?.[0];
  const c = ch?.message?.content;
  const text = Array.isArray(c) ? c.map((p) => p.text || '').join('') : c || '';
  if (!text.trim() && ch?.finish_reason === 'length') throw new Error('ChatGPT: odpověď se nevešla do limitu. Zkus to znovu nebo jiný model.');
  if (!text.trim() && ch?.message?.refusal) throw new Error('ChatGPT odmítl obrázek zpracovat: ' + ch.message.refusal);
  return text;
}

/** Vybere z /v1/models jen modely, které dávají smysl pro čtení fotek (textové GPT). */
export function filterOpenAiModels(list) {
  const bad = /(audio|realtime|tts|transcribe|whisper|image|embed|moderation|search|codex|dall|sora|instruct|computer|deep-research)/i;
  return (list || [])
    .map((m) => m.id)
    .filter((id) => /^(gpt-|chatgpt-|o\d)/i.test(id) && !bad.test(id))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
