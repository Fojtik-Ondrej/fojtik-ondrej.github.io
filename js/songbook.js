// Import celého zpěvníku: prompt pro jednu stranu, rozbor odpovědi a sloučení písní přes strany.
// Bez závislostí na prohlížeči (běží i v Node – testy).
import { textRules, COORD_RULES, cleanAiText, verseWarning, normChordName } from './aiparse.js';
import { applyGeometry, groupByLines } from './geometry.js';
import { fillVerseChords } from './verses.js';
import { titleFromLyrics } from './songtext.js';

/** Pokyny pro jednu stranu zpěvníku. style: 'coords' (výchozí, akordy podle souřadnic) nebo 'classic'. */
export function bookPrompt(style = 'coords') {
  const coords = style !== 'classic';
  return `Toto je jedna strana ze zpěvníku s písničkami a akordy. Strana může být otočená. Může na ní být víc písniček, písnička může začínat nebo končit uprostřed strany nebo pokračovat na další straně. Strana může být také přebal, obsah, předmluva nebo prázdná.

Vrať přesně jeden JSON objekt a nic dalšího:
{"kind": "songs", "contents": [{"number": "", "title": ""}], "songs": [{"number": "", "title": "", "author": "", "note": "", ${coords ? '"chords": [{"c": "", "x": 0, "y": 0}], "lines": [{"y": 0, "syl": ""}], ' : ''}"text": "", "continues_previous": false, "continues_next": false, "unsure": ""}]}

kind: "songs", když na straně jsou písničky. "contents", když je strana obsah zpěvníku (seznam čísel a názvů písní). "other" pro vše ostatní: přebal a obálka (obrázek, název zpěvníku, vydavatel, rok), titulní strana, zadní strana, předmluva, rejstřík, poznámky, reklama, prázdná strana. Z přebalu ani z titulní strany nikdy nedělej písničku: vrať kind "other" a prázdné songs.
contents: jen u kind "contents". Každá položka seznamu: number je číslo písně (jen číslice), title je název bez čísla. Jinak prázdné pole.
songs: písně na straně v pořadí shora dolů (u dvou sloupců nejdřív levý, pak pravý). Jen u kind "songs", jinak prázdné pole.
number: číslo písně u jejího názvu, jen číslice ("47"). Když číslo u písně není, "".
title: název písně tak, jak je na straně napsaný, ale BEZ čísla písně. Když na straně žádný název není (stojí tam jen číslo), napiš "". Když je název vytištěný jen jako první slova prvního řádku textu (často velkými písmeny), nech title prázdné a ta slova ponech v textu. Název z prvních slov doplní aplikace.
author: autor nebo interpret, jen když je uvedený, jinak "". Nic nehledej na internetu.
note: kapodastr, ladění, tempo nebo jiná poznámka (např. "Capo 2", "Bez druhé sloky"), jinak "".
${coords ? 'chords a lines: popsáno v části POLOHA níže; souřadnice se měří na celé straně a patří vždy jen k této písni. Vyplň je před polem text.\n' : ''}text: samotná písnička, řádky odděluj znakem nového řádku. Číslo písně a název do textu nepiš.
continues_previous: true, když začátek strany je pokračování písně z předchozí strany (nahoře není číslo ani název a text navazuje).
continues_next: true, když píseň na konci strany zjevně pokračuje na další straně.
unsure: krátce česky, v čem si nejsi jistý (nečitelné místo, nejasná hranice mezi písněmi, nejasné číslo nebo název), jinak "".

${textRules(style)}${coords ? '\n\n' + COORD_RULES : ''}`;
}

export const BOOK_PROMPT = bookPrompt('coords');

export const CHORDS_SCHEMA = { type: 'array', items: { type: 'object', properties: { c: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['c', 'x', 'y'], additionalProperties: false } };
export const LINES_SCHEMA = { type: 'array', items: { type: 'object', properties: { y: { type: 'number' }, syl: { type: 'string' } }, required: ['y', 'syl'], additionalProperties: false } };

/** Schéma odpovědi pro jednu stranu zpěvníku (styl 'classic' je bez polí chords a lines). */
export function bookSchema(style = 'coords') {
  const coords = style !== 'classic';
  const song = {
    number: { type: 'string' }, title: { type: 'string' }, author: { type: 'string' }, note: { type: 'string' },
    ...(coords ? { chords: CHORDS_SCHEMA, lines: LINES_SCHEMA } : {}),
    text: { type: 'string' },
    continues_previous: { type: 'boolean' }, continues_next: { type: 'boolean' }, unsure: { type: 'string' },
  };
  return {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['songs', 'contents', 'other'] },
      contents: { type: 'array', items: { type: 'object', properties: { number: { type: 'string' }, title: { type: 'string' } }, required: ['number', 'title'], additionalProperties: false } },
      songs: { type: 'array', items: { type: 'object', properties: song, required: Object.keys(song), additionalProperties: false } },
    },
    required: ['kind', 'contents', 'songs'],
    additionalProperties: false,
  };
}

export const BOOK_SCHEMA = bookSchema('coords');

// ---------- pomocné funkce ----------

/** Čísla slok ("1. sloka", "2. sloka"), které nemají žádný akord, když je aspoň jedna jiná sloka s akordy má. */
export function sectionsWithoutChords(text) {
  const parts = [];
  let cur = null;
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(\d+)\s*\.\s*sloka\s*$/i.exec(line);
    if (m) { cur = { n: m[1], chords: false, words: false }; parts.push(cur); continue; }
    if (!cur) continue;
    if (/^\s*(refr[eé]n|ref\.?|předehra|mezihra|dohra|bridge)\s*:?\s*$/i.test(line)) { cur = null; continue; }
    if (/\[[^\]]+\]/.test(line)) cur.chords = true;
    if (line.replace(/\[[^\]]*\]/g, '').trim()) cur.words = true;
  }
  const real = parts.filter((p) => p.words);
  if (real.length < 2 || !real.some((p) => p.chords)) return [];
  return real.filter((p) => !p.chords).map((p) => p.n);
}

/** Číslo písně jako řetězec číslic ("047" → "47"), jinak "". */
export function cleanNumber(n) {
  const m = /\d{1,4}/.exec(String(n ?? ''));
  return m ? String(parseInt(m[0], 10)) : '';
}

const minus = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Název písně bez čísla ve zpěvníku. Číslo se odstraní, když je to číslo písně nebo má za sebou tečku/závorku ("47. Název");
 * název jako "1000 mil" zůstane. VERZÁLKY se převedou na normální velikost písmen.
 */
export function cleanSongTitle(title, number = '') {
  let t = String(title ?? '').trim().replace(/^\{(.*)\}$/, '$1').replace(/^(?:title|název|nazev)\s*:\s*/i, '').trim();
  const m = /^(?:č\.|c\.|no\.?|#)?\s*(\d{1,4})\s*([.):\-–—]?)\s*(?=\S)/i.exec(t);
  if (m && t.slice(m[0].length).trim()) {
    const same = number && String(parseInt(m[1], 10)) === String(number);
    if (same || m[2] === '.' || m[2] === ')' || /^(?:č\.|c\.|no|#)/i.test(m[0])) t = t.slice(m[0].length).trim();
  }
  t = t.replace(/^[-–—:.\s]+|[\s:]+$/g, '');
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 3 && letters === letters.toUpperCase()) t = t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  return t;
}

/** "1-5, 9, 12-14" → [1,2,3,4,5,9,12,13,14]; hodnoty mimo 1..max se zahodí. Chyba → null. */
export function parsePageSpec(spec, max) {
  const out = new Set();
  const s = String(spec ?? '').trim();
  if (!s) return null;
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!m) return null;
    let a = parseInt(m[1], 10);
    let b = m[2] ? parseInt(m[2], 10) : a;
    if (a > b) [a, b] = [b, a];
    for (let p = Math.max(1, a); p <= Math.min(max, b); p++) out.add(p);
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}

/** Přečte odpověď AI pro jednu stranu. Vrací { kind, contents, songs } nebo { failed: true }. */
export function parseBookPage(raw) {
  let s = String(raw ?? '').trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```\s*$/i, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  let obj = null;
  if (a >= 0 && b > a) { try { obj = JSON.parse(s.slice(a, b + 1)); } catch { obj = null; } }
  if (!obj || typeof obj !== 'object') return { failed: true, reason: 'Odpověď AI nešla přečíst (nejspíš byla uříznutá).' };
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const kind = ['songs', 'contents', 'other'].includes(obj.kind) ? obj.kind : 'songs';
  const contents = (Array.isArray(obj.contents) ? obj.contents : [])
    .map((c) => ({ number: cleanNumber(c?.number), title: cleanSongTitle(str(c?.title), cleanNumber(c?.number)) }))
    .filter((c) => c.number && c.title);
  const songs = (Array.isArray(obj.songs) ? obj.songs : []).map((x) => {
    // akordy podle souřadnic (když je AI poslala), jinak zůstávají tak, jak je napsala AI do textu
    const g = applyGeometry(cleanAiText(str(x?.text)), groupByLines(x?.chords, x?.lines), { normChord: normChordName });
    return {
      number: cleanNumber(x?.number),
      title: str(x?.title),
      author: str(x?.author),
      note: str(x?.note),
      text: g.text,
      continuesPrev: x?.continues_previous === true,
      continuesNext: x?.continues_next === true,
      geoFailed: Array.isArray(x?.lines) && x.lines.length > 0 && !g.applied,
      unsure: [str(x?.unsure), ...g.notes].filter(Boolean).join(' '),
    };
  }).filter((x) => x.text.trim());
  return { kind, contents, songs };
}

// ---------- sloučení písní přes strany ----------

/**
 * Skládá písně ze stran zpracovaných POSTUPNĚ (po jedné, ve vzestupném pořadí).
 * addPage() vrací písně, které jsou už hotové (další strana na ně nenavazuje), finish() zbytek.
 * Každá píseň: { number, title, author, note, text, pages[], review[] (důvody ke kontrole) }.
 */
export class BookMerger {
  constructor({ toc = {} } = {}) {
    this.toc = { ...toc }; // číslo -> název (z obsahu zpěvníku)
    this.open = null; // rozpracovaná píseň, která může pokračovat na další straně
    this.lastPage = null;
    this.failedPages = [];
    this.seen = new Map(); // číslo -> počet výskytů
    this.all = [];
  }

  /** @param result výsledek parseBookPage (nebo null při chybě) */
  addPage(page, result, error = '') {
    const done = [];
    const gap = this.lastPage !== null && page !== this.lastPage + 1; // vynechaná strana (chyba nebo mimo rozsah)
    const close = (note) => {
      if (!this.open) return;
      if (note) this.open.review.push(note);
      done.push(this._close());
    };
    if (gap && this.open) close('Konec písničky je na straně, která se nenačetla.');
    this.lastPage = page;
    if (!result || result.failed) {
      this.failedPages.push({ page, error: error || result?.reason || 'Neznámá chyba' });
      close(`Pokračování na straně ${page} se nepodařilo přečíst.`);
      return done;
    }
    for (const c of result.contents || []) this.toc[c.number] = c.title;
    let songs = result.songs || [];
    // přebal, titulní strana, obsah, předmluva: když AI i tak vrátí „písničku“, vezme se jen tehdy, když vypadá jako opravdová
    // (má akordy a víc řádků). Obrázek na přebalu bez akordů tak písničkou nikdy nebude.
    if (result.kind && result.kind !== 'songs') songs = songs.filter((x) => /\[[^\]\n]+\]/.test(x.text) && x.text.trim().split('\n').length >= 2);
    songs.forEach((s, j) => {
      const cont = j === 0 && (s.continuesPrev || (!s.number && !s.title));
      if (cont && this.open) {
        this.open.text = this.open.text.replace(/\s+$/, '') + '\n' + s.text;
        this.open.pages.push(page);
        this.open.continuesNext = s.continuesNext;
        if (s.unsure) this.open.review.push(`Strana ${page}: ${s.unsure}`);
      } else {
        close(this.open?.continuesNext ? 'Píseň zřejmě pokračuje na další straně, pokračování se nenašlo.' : '');
        const song = { number: s.number, titleRaw: s.title, author: s.author, note: s.note, text: s.text, pages: [page], review: [], continuesNext: s.continuesNext };
        if (cont) song.review.push('Začátek písničky na předchozí straně chybí.');
        if (s.unsure) song.review.push(`Strana ${page}: ${s.unsure}`);
        this.open = song;
        this.all.push(song);
      }
      if (j < songs.length - 1 || !this.open.continuesNext) close(); // za touto písní už je jiná, nebo nepokračuje
    });
    return done.filter(Boolean);
  }

  finish() {
    const done = [];
    if (this.open) { this.open.review.push('Import skončil uprostřed písničky, konec může chybět.'); done.push(this._close()); }
    return done.filter(Boolean);
  }

  /** Dodatečné doplnění názvů, až když se obsah našel (např. byl na konci zpěvníku). Vrací písně, kterým se název změnil. */
  retitle(songs = this.all) {
    const changed = [];
    for (const s of songs) {
      if (s.titleFromToc || !s.number || !this.toc[s.number]) continue;
      const before = s.title;
      this._title(s);
      if (s.title !== before) changed.push(s);
    }
    return changed;
  }

  _close() {
    const s = this.open;
    if (!s) return null;
    this.open = null;
    this._title(s);
    this._fillVerses(s);
    this._checks(s);
    return s;
  }

  /** Sloky bez akordů dostanou akordy z první sloky (podle řádků a slabik). */
  _fillVerses(s) {
    const f = fillVerseChords(s.text);
    if (!f.filled.length) return;
    s.text = f.text;
    s.review = s.review.filter((r) => !/^Akordy ve slo/.test(r));
    if (f.mismatch.length) s.review.push(verseWarning(f));
  }

  _title(s) {
    const page = cleanSongTitle(s.titleRaw, s.number);
    const toc = s.number ? this.toc[s.number] : '';
    s.review = s.review.filter((r) => !/^Název/.test(r));
    if (toc) {
      s.title = toc;
      s.titleFromToc = true;
      if (page && minus(page) && !minus(toc).includes(minus(page)) && !minus(page).includes(minus(toc))) s.review.push(`Název na straně („${page}“) se liší od obsahu („${toc}“).`);
    } else if (page) {
      s.title = page;
    } else {
      // píseň název nemá: vezmou se první 3 až 5 slov textu (bez značky ke kontrole, je to záměr)
      s.title = titleFromLyrics(s.text);
      s.titleDerived = !!s.title;
      if (!s.title) s.review.push('Název nenalezen.');
    }
  }

  _checks(s) {
    if (s.number) this.seen.set(s.number, (this.seen.get(s.number) || 0) + 1);
    if (s.number && this.seen.get(s.number) > 1) s.review.push(`Číslo ${s.number} se ve zpěvníku opakuje.`);
    if (s.text.split('\n').filter((l) => l.trim()).length < 2) s.review.push('Velmi krátký text.');
    if (!/\[[^\]]+\]/.test(s.text)) s.review.push('Nenašly se žádné akordy.');
    if (/\?/.test(s.text.replace(/\[[^\]]*\]/g, ''))) s.review.push('V textu je nečitelné místo (?).');
    const bare = sectionsWithoutChords(s.text);
    if (bare.length) s.review.push(`Ve ${bare.length === 1 ? 'sloce' : 'slokách'} ${bare.join(', ')} chybí akordy.`);
    s.review = [...new Set(s.review)];
  }

  /** Čísla z obsahu, ke kterým se nenašla píseň. */
  missing(foundNumbers) {
    const have = new Set(foundNumbers);
    return Object.keys(this.toc).filter((n) => !have.has(n)).sort((a, b) => a - b);
  }
}
