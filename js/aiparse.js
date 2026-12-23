// AI: prompt, rozbor odpovědi a srozumitelné chyby. Bez závislostí na prohlížeči (běží i v Node – testy).

export const AI_PROMPT = `Na fotce nebo skenu je písnička s akordy. Stránka může být otočená a může být notový zápis s akordovými značkami. Vytáhni z ní jen to, co potřebuje kytarista při zpěvu, a vrať to jako JSON.

Vrať přesně jeden JSON objekt a nic dalšího:
{"title": "", "author": "", "note": "", "text": ""}

title: Název písničky, nejvýraznější (největší) nápis nahoře. Jen název, bez závorek, bez autora. Když ho nepoznáš, "".
author: Autor nebo interpret, jen pokud je na stránce uvedený. Nic nehledej na internetu a nic si nedomýšlej, jinak "".
note: Kapodastr, ladění nebo tempo, pokud jsou na stránce (např. "Capo 2"). Jinak "". Kapodastr nikdy nezapočítávej do akordů.
text: Samotná písnička, řádky odděluj znakem nového řádku.

FORMÁT TEXTU (velmi důležité)
- Akordy piš přímo do řádku se slovy, v hranatých závorkách, těsně PŘED slabiku, nad kterou akord stojí na stránce: "[C6]Ty [Cmaj7]jsi, Bože věrný". Žádné zarovnávání mezerami a žádné samostatné řádky s akordy nad textem. Akord může být i uprostřed slova: "Bo[Am]že".
- Akordy přepiš přesně, jak jsou napsané (Bmi, D/F#, (D), H, B, C6, F#°). Nic netransponuj a nepřepisuj do jiného zápisu.
- Akordy bez slov (předehra, mezihra, dohra) napiš na samostatný řádek jen jako akordy: "[Am] [G] [F]".
- Slova přepiš česky, s diakritikou, nic nepřidávej a nevynechávej. Co je nečitelné, nahraď znakem ?.
- Každý řádek patří jen té sloce, ve které stojí. Nikdy nepřenášej slova z jedné sloky do druhé, každá sloka má vlastní slova.

SLOKY
- Číslo na začátku řádku textu (1., 2., 3.) je číslo sloky. Pod jednou osnovou bývá víc řádků textu pod sebou (1., 2.): jsou to různé sloky zpívané na stejnou melodii.
- Každou sloku vypiš celou a vcelku. Před ni dej samostatný řádek "1. sloka", "2. sloka" atd. Teprve po konci celé 1. sloky následuje 2. sloka. Řádky různých slok nikdy nestřídej.
- Sloka často pokračuje na další osnově. Když mezi osnovami není značka opakování, text sloky pokračuje, i když je u dalšího řádku znovu číslo sloky. Například řádek "1." na druhé osnově je pokračování 1. sloky.
- Akordy napiš u každé sloky znovu. Ve 2. sloce patří akord nad slabiku, která stojí ve stejném místě osnovy (pod stejnou notou) jako v 1. sloce.
- Refrén (Ref.) napiš pod samostatný řádek "Refrén". Podobně Předehra, Mezihra, Bridge, Dohra. Části odděl prázdným řádkem.
- Úsek označený jako opakovaný (|: :|, 1. a 2. závorka, D.C., "x2") napiš jen jednou, bez značek opakování.

CO VYNECHAT
- Noty, osnovy, taktové čáry, tabulatury, čísla taktů, obrázky, copyright a nakladatele.
- Cokoli napsané rukou (akordy, poznámky, šipky, škrtance, podtržení). Výjimka: pokud je celá stránka psaná rukou, přepiš ji celou.
- Pomlčky mezi slabikami. V notách bývají slova rozdělená ("Bo-že věr-ný", "Pa - ne"): spoj je do celých slov ("Bože věrný", "Pane"). Pomlčku napiš jen tehdy, když jsi si 100% jistý, že do slova patří, což se stává téměř nikdy. Čárky a čáry protažení slabiky (____) taky vynech.
- Do pole text nikdy nepiš název, autora, poznámku ani žádné složené závorky.`;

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
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  if (!obj || typeof obj.text !== 'string' || !obj.text.trim()) {
    // AI neposlala JSON: bereme celou odpověď jako text písničky
    return { ...finish({ text: s }), plain: true };
  }
  return finish({ title: str(obj.title), author: str(obj.author ?? obj.artist), note: str(obj.note), text: obj.text });
}

/** Společný úklid: direktivy {title: …}, pomlčky ve slovech, mezery. Hodnoty z polí mají přednost před direktivami. */
function finish({ title = '', author = '', note = '', text = '' }) {
  const d = extractDirectives(text);
  return {
    title: cleanTitle(title) || d.title,
    author: author || d.author,
    note: note || d.note,
    text: tidyText(removeSyllableHyphens(d.text)),
  };
}

const DIRECTIVE = /^\s*\{\s*([^{}:]+?)\s*(?::\s*(.*?))?\s*\}\s*$/;
const KEYS = {
  title: 'title', t: 'title', nazev: 'title', název: 'title',
  artist: 'author', author: 'author', autor: 'author', subtitle: 'author', st: 'author', composer: 'author', lyricist: 'author', interpret: 'author',
  capo: 'capo', comment: 'note', c: 'note', note: 'note', poznamka: 'note', poznámka: 'note',
};
const SECTIONS = { start_of_chorus: 'Refrén', soc: 'Refrén', start_of_verse: 'Sloka', sov: 'Sloka', start_of_bridge: 'Bridge', sob: 'Bridge' };

/**
 * Řádky ve složených závorkách ({title: Název}, {artist: …}, {capo: 2}, {start_of_chorus}) se z textu vyndají
 * a vrátí se jako pole. Samotný první řádek {Název} (bez dvojtečky) se bere jako název.
 */
export function extractDirectives(text) {
  const out = { title: '', author: '', note: '', text: '' };
  const notes = [];
  const lines = String(text ?? '').split(/\r?\n/);
  const kept = [];
  let seenContent = false;
  for (const line of lines) {
    const m = DIRECTIVE.exec(line);
    if (!m) { if (line.trim()) seenContent = true; kept.push(line); continue; }
    const key = m[1].trim().toLowerCase();
    const val = (m[2] ?? '').trim();
    if (m[2] === undefined && !seenContent && !out.title && !SECTIONS[key] && !/^(end_of|eoc|eov|eob|new_|ns$|np$|column)/.test(key)) { out.title = m[1].trim(); seenContent = true; continue; }
    if (SECTIONS[key]) { kept.push(SECTIONS[key]); continue; }
    const k = KEYS[key];
    if (k === 'title' && val && !out.title) out.title = val;
    else if (k === 'author' && val && !out.author) out.author = val;
    else if (k === 'capo' && val) notes.push('Capo ' + val);
    else if (k === 'note' && val) notes.push(val);
    // ostatní direktivy (end_of_chorus, …) se zahodí
  }
  out.note = notes.join('; ');
  out.text = kept.join('\n');
  return out;
}

function cleanTitle(t) {
  return String(t || '').trim().replace(/^\{(.*)\}$/, '$1').replace(/^(?:title|název|nazev)\s*:\s*/i, '').trim();
}

/**
 * Smaže pomlčky, kterými notový zápis dělí slova na slabiky ("Bo-že", "ne-o-chvěj-ný").
 * Platí jen mezi malými písmeny (a případným [akordem] za pomlčkou), tedy "Ježíš-Spasitel" zůstane.
 */
export function removeSyllableHyphens(text) {
  return String(text).replace(/(?<=\p{Ll}(?:\[[^\]\n]*\])?)[-‐‑–](?=(?:\[[^\]\n]*\])?\p{Ll})/gu, '');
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
