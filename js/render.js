// Vykreslení písničky do HTML: akordy přesně nad slabikami, zalamování po slovech.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function chordSpan(c, fmt) {
  const shown = fmt(c);
  if (!c.chord) return `<b class="k off">${esc(shown)}</b>`;
  const core = shown.replace(/^[(\[]+|[)\],;]+$/g, '');
  return `<b class="k" data-chord="${esc(core)}">${esc(shown)}</b>`;
}

function lyricLine(line, fmt) {
  const text = line.text;
  // akordy ležící na mezeře patří k následujícímu slovu
  const byIdx = new Map();
  for (const c of line.chords) {
    let i = Math.min(c.idx, text.length);
    while (i < text.length && /\s/.test(text[i])) i++;
    if (!byIdx.has(i)) byIdx.set(i, []);
    byIdx.get(i).push(c);
  }
  let html = '';
  let i = 0;
  const n = text.length;
  const seg = (from, to) => {
    const chords = byIdx.get(from);
    const t = text.slice(from, to);
    const c = chords ? chords.map((x) => chordSpan(x, fmt)).join(' ') : '';
    return `<span class="s"><span class="c">${c}</span><span class="t">${esc(t)}</span></span>`;
  };
  while (i < n) {
    if (/\s/.test(text[i])) {
      let j = i;
      while (j < n && /\s/.test(text[j])) j++;
      html += esc(text.slice(i, j));
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !/\s/.test(text[j])) j++;
    // slovo [i, j) rozdělené podle akordů uvnitř
    const cuts = [i, ...[...byIdx.keys()].filter((k) => k > i && k < j).sort((a, b) => a - b), j];
    html += '<span class="w">';
    for (let k = 0; k < cuts.length - 1; k++) html += seg(cuts[k], cuts[k + 1]);
    html += '</span>';
    i = j;
  }
  // akordy za koncem textu
  if (byIdx.has(n)) html += (n ? ' ' : '') + `<span class="w">${seg(n, n)}</span>`;
  return `<div class="ln ly">${html}</div>`;
}

function chordOnlyLine(line, fmt) {
  let html = '';
  let end = 0;
  for (const c of line.chords) {
    const gap = Math.max(0, c.col - end);
    html += `<span class="co" style="margin-left:${(gap * 0.52).toFixed(2)}em">${chordSpan(c, fmt)}</span>`;
    end = c.col + c.tok.length;
  }
  return `<div class="ln co-line">${html}</div>`;
}

/** lines = parseSong(...), fmt = makeChordFormatter(...) -> HTML */
export function renderSongHTML(lines, fmt) {
  let out = '';
  for (const l of lines) {
    if (l.t === 'blank') out += '<div class="ln blank"></div>';
    else if (l.t === 'section') out += `<div class="ln sec">${esc(l.text)}</div>`;
    else if (l.t === 'text') out += `<div class="ln tx">${esc(l.text)}</div>`;
    else if (l.t === 'chords') out += chordOnlyLine(l, fmt);
    else out += lyricLine(l, fmt);
  }
  return out.replace(/(<div class="ln blank"><\/div>){2,}/g, '<div class="ln blank"></div>');
}
