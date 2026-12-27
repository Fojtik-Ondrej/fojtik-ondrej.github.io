// AI: prompt, rozbor odpovědi a srozumitelné chyby. Bez závislostí na prohlížeči (běží i v Node – testy).
import { fillVerseChords } from './verses.js';

/** Pravidla pro zápis textu, společná pro jednu písničku i celý zpěvník. */
export const TEXT_RULES = `FORMÁT TEXTU (velmi důležité)
- Akordy piš přímo do řádku se slovy, v hranatých závorkách, těsně PŘED slabiku, nad kterou akord stojí na stránce: "[C6]Ty [Cmaj7]jsi, Bože věrný". Žádné zarovnávání mezerami a žádné samostatné řádky s akordy nad textem. Akord může být i uprostřed slova: "Bo[Am]že".

UMÍSTĚNÍ AKORDŮ (nejčastější chyba, buď velmi pečlivý)
- Notovou stránku zpracuj osnovu po osnově, shora dolů. U každé osnovy nejdřív najdi VŠECHNY akordové značky nad ní (zleva doprava), pak řádek textu přímo pod touto osnovou. Každý akord přiřaď slabice podle svislé čáry: spusť z akordu kolmici dolů (rovnoběžně s okrajem stránky). Slabika, kterou kolmice protne, je ta, před kterou akord napíšeš.
- Akordy nad osnovou patří textu POD touto osnovou. Značka úplně na začátku osnovy (těsně nad levým okrajem, tedy pod řádkem textu předchozí osnovy) patří k NÁSLEDUJÍCÍMU řádku textu, nikdy ne na konec předchozího.
- Jedna osnova je jeden řádek textu. Řádky osnov nespojuj do jednoho a nezalamuj jeden řádek na dva.
- Žádný akord nevynechej a žádný nepřidej. Počet akordů v řádku musí odpovídat počtu značek nad jeho osnovou, opakované značky se počítají zvlášť ("D G D G" jsou čtyři akordy).
- Když pod akordem žádná slabika nestojí (pauza, mezihra, dlouhá nota bez textu, konec osnovy), napiš ho na konec řádku téže osnovy, ne na jiný řádek: "bojujte dál, [A7]".
- Akord patří přesně na tu slabiku, nad kterou stojí, ne automaticky na začátek slova: "Hos[A6]po[H7]din", když jsou značky nad slabikami "po" a "din".
- Značky nad osnovou, které nejsou akordy (číslo taktu, 1. a 2. závorka, D.S., Fine, tempo), mezi akordy nepiš.
- Akordy přepiš přesně, jak jsou napsané (Bmi, D/F#, H, B, C6, F#°). Nic netransponuj a nepřepisuj do jiného zápisu. Jediná výjimka: v českých zpěvnících se moll často píše malým písmenem (a, e, fis, h, dmi, ami). Takový akord přepiš velkým písmenem s koncovkou mi: Ami, Emi, F#mi, Hmi, Dmi. Velké písmeno je dur: Fis je F#, Cis je C#, Es je Eb, As je Ab (nikdy F#mi).
- Akord v kulatých závorkách, např. (g) nebo (D), je volitelný. Závorky nepiš, zapiš jen samotný akord, tedy (g) jako [Gmi] a (D) jako [D].
- Akordy bez slov (předehra, mezihra, dohra) napiš na samostatný řádek jen jako akordy: "[Am] [G] [F]".
- Slova přepiš česky, s diakritikou, nic nepřidávej a nevynechávej. Jednopísmenná slova k, s, v, z, o, u, a, i jsou samostatná slova a nikdy se nelepí na následující slovo: "se k nebi tyčí" (ne "knebi"), "v jednom tónu", "z pece", "s ním". Co je nečitelné, nahraď znakem ?.
- Mezery: slabiky jednoho slova jsou v notách spojené pomlčkou ("ne - bi"), slova od sebe jsou oddělená mezerou bez pomlčky, i když je mezera v notách velká. Mezera patří jen MEZI slova, nikdy doprostřed slova. Text v notách bývá pod notami roztažený s velkými mezerami, ale to nejsou mezery mezi slovy. Slova poznáš podle významu: "sil-něj-ší" je "silnější", "j e" je "je", nikdy "siln ější" ani "j e".
- Každý řádek patří jen té sloce, ve které stojí. Nikdy nepřenášej slova z jedné sloky do druhé, každá sloka má vlastní slova.

SLOKY
- Číslo na začátku řádku textu (1., 2., 3.) je číslo sloky. Pod jednou osnovou bývá víc řádků textu pod sebou (1., 2.): jsou to různé sloky zpívané na stejnou melodii.
- Každou sloku vypiš celou a vcelku. Před ni dej samostatný řádek "1. sloka", "2. sloka" atd. Teprve po konci celé 1. sloky následuje 2. sloka. Řádky různých slok nikdy nestřídej.
- Sloka často pokračuje na další osnově. Když mezi osnovami není značka opakování, text sloky pokračuje, i když je u dalšího řádku znovu číslo sloky. Například řádek "1." na druhé osnově je pokračování 1. sloky.
- Akordy piš jen tam, kde opravdu stojí na stránce. Sloky vytištěné pod notami (1., 2., 3. pod sebou pod jednou osnovou): akord patří před slabiku, která ve sloce stojí pod stejnou notou nebo dobou jako v 1. sloce.
- Sloky vytištěné mimo notový zápis (obyčejný text bez akordů, např. pod osnovami) přepiš jen jako slova, BEZ akordů. Žádné akordy do nich nedoplňuj, nehádej je a nekopíruj z jiné sloky: aplikace je doplní sama podle 1. sloky, spolehlivěji než ty.
- Zpívané slovo "Ref." na konci řádku sloky (odkaz na refrén) ponech v textu.
- Refrén (Ref.) napiš pod samostatný řádek "Refrén". Podobně Předehra, Mezihra, Bridge, Dohra. Části odděl prázdným řádkem.
- Úsek označený jako opakovaný (|: :|, 1. a 2. závorka, D.C., "x2") napiš jen jednou, bez značek opakování.

CO VYNECHAT
- Noty, osnovy, taktové čáry, tabulatury, čísla taktů, obrázky, copyright a nakladatele.
- Cokoli napsané rukou (akordy, poznámky, šipky, škrtance, podtržení). Výjimka: pokud je celá stránka psaná rukou, přepiš ji celou.
- Pomlčky mezi slabikami. V notách bývají slova rozdělená ("Bo-že věr-ný", "Pa - ne"): spoj je do celých slov ("Bože věrný", "Pane"). Pomlčku napiš jen tehdy, když jsi si 100% jistý, že do slova patří, což se stává téměř nikdy. Čárky a čáry protažení slabiky (____) taky vynech.
- Do pole text nikdy nepiš název, autora, poznámku ani žádné složené závorky.`;

export const AI_PROMPT = `Na fotce nebo skenu je písnička s akordy. Stránka může být otočená a může být notový zápis s akordovými značkami. Vytáhni z ní jen to, co potřebuje kytarista při zpěvu, a vrať to jako JSON.

Vrať přesně jeden JSON objekt a nic dalšího:
{"title": "", "author": "", "note": "", "staves": [""], "text": ""}

title: Název písničky, nejvýraznější (největší) nápis nahoře. Jen název, bez závorek, bez autora. Když ho nepoznáš, "". Když je název vytištěný přímo jako první slova prvního řádku textu u not (často velkými písmeny), nech title prázdné a ta slova ponech v textu. Název z prvních slov doplní aplikace sama.
author: Autor nebo interpret, jen pokud je na stránce uvedený. Nic nehledej na internetu a nic si nedomýšlej, jinak "".
note: Kapodastr, ladění nebo tempo, pokud jsou na stránce (např. "Capo 2"). Jinak "". Kapodastr nikdy nezapočítávej do akordů.
staves: Pracovní výpis PŘED textem, jeden řetězec na každou osnovu shora dolů: nejdřív všechny akordové značky nad touto osnovou zleva doprava, pak znak | a první dvě slova textu pod ní, např. "D G D G | Bojujte, bojujte". Osnova bez akordů: "| první slova". Podle tohoto výpisu pak napiš text. Když na stránce nejsou noty ani akordy nad textem, vrať prázdné pole.
text: Samotná písnička, řádky odděluj znakem nového řádku. Akordy v textu musí přesně odpovídat výpisu staves.

${TEXT_RULES}`;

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
  return finish({ title: str(obj.title), author: str(obj.author ?? obj.artist), note: str(obj.note), text: obj.text, staves: obj.staves });
}

const VALID1 = new Set(['a', 'i', 'k', 'o', 'ó', 's', 'u', 'v', 'z']); // jednopísmenná česká slova
const VOWELLESS = new Set(['pln', 'vlk', 'krk', 'prst', 'smrt', 'čtvrt', 'trh', 'vrch', 'hrst', 'pst', 'hm', 'hmm', 'brr', 'ps', 'ch']);
const CHORDISH = /^[A-Ha-h][#b]?(mi|m|maj7?|dim|aug|sus[24]?|add\d+)?\d*(\/[A-Ha-h][#b]?)?[°+]?$/;

/**
 * Spojí slova, která AI rozdělila mezerou: "j e" → "je", "siln ější" → "silnější".
 * Jen jistá pravidla: osamělé písmeno, které není české slovo (a i k o s u v z), a slovo, které nemůže začínat na ě/ů/ň/ý.
 * Řádky složené jen z akordů se nechávají být.
 */
export function fixSplitWords(text) {
  const core = (t) => t.replace(/\[[^\]]*\]/g, '');
  const letters = (t) => core(t).replace(/[^\p{L}]/gu, '');
  return String(text).split('\n').map((line) => {
    if (/ {2}/.test(line) || !line.trim()) return line;
    const t = line.split(' ');
    if (t.every((x) => !core(x) || CHORDISH.test(core(x).replace(/[()]/g, '')))) return line; // jen akordy
    for (let i = 0; i < t.length - 1;) {
      const ca = core(t[i]);
      const cb = core(t[i + 1]);
      const la = letters(t[i]);
      const lb = letters(t[i + 1]);
      const aPure = /^\p{L}+$/u.test(ca);
      let join = false;
      if (aPure && lb && /^\p{Ll}/u.test(cb)) {
        const fragA = la.length === 1 ? !VALID1.has(la.toLowerCase()) : !/[aeiouyáéěíóúůý]/i.test(la) && !VOWELLESS.has(la.toLowerCase());
        // osamělé písmeno za slovem patří k tomuto slovu jen tehdy, když za ním už další slovo nenásleduje ("nikd y,"),
        // jinak může být začátkem dalšího rozděleného slova ("Pane j e můj")
        const nextWord = t[i + 2] !== undefined && /^\p{Ll}/u.test(core(t[i + 2]));
        const fragB = /^\p{L}[^\p{L}]*$/u.test(cb) && lb.length === 1 && !VALID1.has(lb) && la.length >= 1 && (!nextWord || /[^\p{L}]$/u.test(cb));
        const badStart = /^[ěůňý]/u.test(cb);
        join = fragA || fragB || badStart;
      }
      if (join) { t.splice(i, 2, t[i] + t[i + 1]); if (i > 0) i--; } else i++;
    }
    return t.join(' ');
  }).join('\n');
}

const ACCID = { is: '#', es: 'b', s: 'b', '#': '#', b: 'b' };

/**
 * Úprava akordových značek [..] od AI: kulaté závorky kolem volitelného akordu se zahodí ([(g)] → [Gmi])
 * a malé písmeno (české moll: e, fis, dmi) se převede na Emi, F#mi, Dmi.
 */
export function normalizeChordTags(text) {
  return String(text).replace(/\[([^\]\n]*)\]/g, (all, inner) => {
    let t = inner.trim();
    if (/^\(\s*[^()]+\s*\)$/.test(t)) t = t.slice(1, -1).trim();
    // velké písmeno + is/es je dur: Fis = F#, Cis = C#, Es = Eb, As = Ab
    const cz = /^([A-H])(is|es)((?:mi|m|maj7?|dim|aug|sus[24]?|add\d+|\d+|\/[A-Ha-h][#b]?|[°+])*)$/.exec(t) || /^([AE])(s)(?!us)((?:mi|m|maj7?|dim|aug|add\d+|\d+|\/[A-Ha-h][#b]?|[°+])*)$/.exec(t);
    if (cz) return `[${cz[1]}${cz[2] === 'is' ? '#' : 'b'}${cz[3]}]`;
    const m = /^([a-h])(is|es|s|#|b)?(mi|m)?(\d{0,2})(\/[A-Ha-h][#b]?)?$/.exec(t);
    if (m && !(m[1] === 'b' && m[2] && !m[3])) {
      const root = m[1].toUpperCase() + (m[2] ? ACCID[m[2]] : '');
      return `[${root}${m[3] ? 'mi' : 'mi'}${m[4]}${m[5] || ''}]`;
    }
    return t === inner ? all : `[${t}]`;
  });
}

/** Úklid textu písně od AI (pomlčky ve slovech, rozdělená slova, mezery na koncích, akordy v závorkách). */
export function cleanAiText(text) {
  return tidyText(fixSplitWords(removeSyllableHyphens(fixCaronApostrophes(normalizeChordTags(String(text ?? ''))))));
}

/** Společný úklid: direktivy {title: …}, pomlčky ve slovech, mezery. Hodnoty z polí mají přednost před direktivami. */
function finish({ staves = null, title = '', author = '', note = '', text = '' }) {
  const d = extractDirectives(text);
  const cleaned = cleanAiText(d.text);
  const f = fillVerseChords(cleaned);
  const out = {
    title: cleanTitle(title) || d.title,
    author: author || d.author,
    note: note || d.note,
    text: f.text,
  };
  const warnings = [];
  const cr = chordRowsCheck(staves, cleaned);
  if (cr) warnings.push(cr);
  if (f.mismatch.length) warnings.push(verseWarning(f));
  if (warnings.length) out.warnings = warnings;
  return out;
}

/**
 * Kontrola proti pracovnímu výpisu "staves": akordy, které AI našla nad osnovami, se porovnají s akordy v textu.
 * Vrací větu o tom, co chybí nebo přebývá, nebo "" (výpis chybí nebo vše sedí).
 */
export function chordRowsCheck(staves, text) {
  if (!Array.isArray(staves) || !staves.length) return '';
  const norm = (tok) => normalizeChordTags(`[${tok}]`).slice(1, -1);
  const want = [];
  for (const row of staves) {
    if (typeof row !== 'string') continue;
    for (const tok of row.split('|')[0].split(/[\s,;]+/)) if (/^\(?[A-Ha-h]/.test(tok) && tok.length <= 12) want.push(norm(tok.replace(/^\(|\)$/g, '')));
  }
  if (!want.length) return '';
  const have = [...String(text).matchAll(/\[([^\]\n]+)\]/g)].map((m) => norm(m[1].trim()));
  const count = (a) => a.reduce((m, c) => m.set(c, (m.get(c) || 0) + 1), new Map());
  const w = count(want);
  const h = count(have);
  const diff = (a, b) => [...a].flatMap(([c, n]) => Array(Math.max(0, n - (b.get(c) || 0))).fill(c));
  const missing = diff(w, h);
  const extra = diff(h, w);
  if (!missing.length && !extra.length) return '';
  const part = (l) => l.slice(0, 6).join(', ') + (l.length > 6 ? '…' : '');
  return `Akordy v textu nesedí s akordy nad notami${missing.length ? ` (chybí: ${part(missing)})` : ''}${extra.length ? ` (navíc: ${part(extra)})` : ''}. Zkontroluj, jestli jsou na správných řádcích.`;
}

/** Upozornění, že akordy ve slokách jsou jen přenesené z 1. sloky a sloky se od ní liší. */
export function verseWarning(f) {
  const n = f.mismatch;
  return `Akordy ve ${n.length === 1 ? 'sloce' : 'slokách'} ${n.join(', ')} jsou přenesené z ${f.ref}. sloky, ale ${n.length === 1 ? 'sloka se liší' : 'sloky se liší'} počtem řádků nebo slabik. Zkontroluj je.`;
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
  const CH = '(?:\\[[^\\]\\n]*\\]|[-‐‑–])*';
  // pomlčky (i dvojité) přímo mezi písmeny, případně s akordem uprostřed: "ob-raz", "bojuj--te", "bojuj-[G]-te"
  let t = String(text).replace(new RegExp(`(?<=\\p{Ll}${CH})[-‐‑–]+(?=${CH}\\p{Ll})`, 'gu'), '');
  // pomlčka obklopená mezerami, jak je v notách vytištěná ("bojuj - te", "slá- -vu"): spojí se, když je aspoň jedna strana krátká (slabika)
  t = t.replace(/(\p{Ll}\p{L}*)((?:[ \t]*[-‐‑]+[ \t]*)+)(\p{Ll}\p{L}*)/gu, (m, a, sep, b) => (/[ \t]/.test(sep) && (a.length <= 3 || b.length <= 3) && !(a.length === 1 && b.length === 1) ? a + b : m));
  return t;
}

/** Apostrof po d, t, n je v tisku háček: "pohled'te" je "pohleďte", "at'" je "ať". */
export function fixCaronApostrophes(text) {
  return String(text).replace(/(?<=\p{L})([dtn])['’´ʼ]/gu, (m, c) => ({ d: 'ď', t: 'ť', n: 'ň' })[c]);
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

const NAMES = { openai: 'ChatGPT', anthropic: 'Claude', gemini: 'Gemini' };
export const providerLabel = (p) => NAMES[p] || 'AI';

/** Sečte „1h2m3.5s“, „250ms“ apod. na sekundy; null, když v textu žádná doba není. */
export function parseDuration(str) {
  let total = 0;
  let found = false;
  for (const m of String(str || '').matchAll(/(\d+(?:\.\d+)?)\s*(ms|h|m|s)(?![a-z])/gi)) {
    const n = parseFloat(m[1]);
    const u = m[2].toLowerCase();
    total += u === 'h' ? n * 3600 : u === 'm' ? n * 60 : u === 's' ? n : n / 1000;
    found = true;
  }
  return found ? total : null;
}

/** Za jak dlouho smí jít požadavek zopakovat, podle textu chyby („try again in 6m0s“, „retry in 25.3s“). */
export function retryWaitSeconds(message = '') {
  const m = /(?:try again|retry)\s+in\s+((?:\d+(?:\.\d+)?\s*(?:ms|h|m|s)\s*)+)/i.exec(String(message));
  return m ? parseDuration(m[1]) : null;
}

/** Je to chyba kvůli vyčerpanému kreditu nebo denní kvótě (čekání na minutu nepomůže)? */
export const isQuotaMessage = (message = '') => /insufficient_quota|exceeded your current quota|credit balance|out of credits|billing|prepa(?:y|id)/i.test(String(message));

export function formatWait(sec) {
  if (sec == null || !isFinite(sec)) return '';
  if (sec < 90) return `${Math.max(1, Math.round(sec))} s`;
  if (sec < 5400) return `${Math.round(sec / 60)} min`;
  const h = Math.floor(sec / 3600);
  const mi = Math.round((sec % 3600) / 60);
  return mi ? `${h} h ${mi} min` : `${h} h`;
}

/** Srozumitelná česká hláška k chybě z API. */
export function explainAiError(provider, status, message = '') {
  const name = providerLabel(provider);
  const m = String(message || '');
  const short = m.length > 180 ? m.slice(0, 177) + '…' : m;
  if (status === 401) return `${name}: klíč nebyl přijat. Zkontroluj, že je zkopírovaný celý a bez mezer.`;
  if (status === 402) return `${name}: vyčerpaný kredit. Dobij ho u poskytovatele.${short ? ` (${short})` : ''}`;
  if (status === 403) return `${name}: přístup odmítnut (${short || '403'}). Klíč nemá právo tento model použít.`;
  if (status === 404 || (/model/i.test(m) && /(not found|does not exist|access)/i.test(m))) return `${name}: tenhle model neexistuje nebo k němu nemáš přístup. V Nastavení zkus „Načíst seznam modelů“ a vyber jiný. (${short})`;
  if (status === 429) {
    const w = retryWaitSeconds(m);
    const where = provider === 'openai' ? ' U ChatGPT zkontroluj na platform.openai.com kredit a limity.' : provider === 'gemini' ? ' U Gemini zkontroluj limity v Google AI Studiu (aistudio.google.com).' : '';
    return `${name}: vyčerpaný limit nebo kredit${w ? `, znovu to půjde asi za ${formatWait(w)}` : ''}.${where}${short ? ` (${short})` : ''}`;
  }
  if (status >= 500) return `${name}: služba má právě potíže (${status}).${provider === 'gemini' && status === 503 ? ' Model je přetížený. Zkus to za chvíli, nebo v Nastavení vyber jiný model (Načíst seznam modelů).' : ' Zkus to za chvíli.'}`;
  return `${name}: ${short || 'chyba ' + status}`;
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

const blocked = (msg) => Object.assign(new Error(msg), { fallback: true });

/** Z odpovědi Gemini (generateContent) vybere text. */
export function geminiText(json) {
  const c = json?.candidates?.[0];
  const text = (c?.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (text.trim()) return text;
  const block = json?.promptFeedback?.blockReason;
  if (block) throw blocked(`Gemini odmítl fotku zpracovat (${block}).`);
  if (c?.finishReason === 'MAX_TOKENS') throw blocked('Gemini: odpověď se nevešla do limitu. Zkus to znovu nebo jiný model.');
  if (c?.finishReason && c.finishReason !== 'STOP') throw blocked(`Gemini nevrátil text (${c.finishReason}).`);
  throw blocked('Gemini nevrátil žádný text.');
}

/** Z odpovědi GET /v1beta/models vybere modely, které umí číst fotky a psát text. */
export function filterGeminiModels(list) {
  const bad = /(tts|image|embed|live|audio|robotics|computer|aqa|imagen|veo|learnlm|banana|native|deep-research)/i;
  return (list || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter((id) => /^gemini-/i.test(id) && !bad.test(id))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
