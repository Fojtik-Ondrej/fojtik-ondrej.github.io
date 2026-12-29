// Nastavení.
import { S, back, loadData } from './state.js';
import { db } from './db.js';
import { saveSettings, applyTheme, DEFAULT_FONT } from './settings.js';
import { $, toast, confirmDialog, icon } from './ui.js';
import { esc } from './render.js';
import { warmUpOcr, listOpenAiModels, listGeminiModels } from './importers.js';

export const APP_VERSION = '1.9.0';

const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

const sw = (key, label, hint = '') => `<label class="setrow"><span class="st"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" class="switch" data-set="${key}" ${S.settings[key] ? 'checked' : ''}></label>`;
const sel = (key, label, opts, hint = '') => `<label class="setrow"><span class="st"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span><select data-set="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(S.settings[key]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;

// řádek s modelem a tlačítkem „Načíst seznam modelů“ (ChatGPT a Gemini)
const MODEL_IDS = { openai: { key: 'openaiKey', model: 'openaiModel', pre: '' }, gemini: { key: 'geminiKey', model: 'geminiModel', pre: 'g-' } };
// údaj, jestli je klíč vyplněný (AI bez klíče se nikdy nepoužije, ani jako záloha)
const ks = (key) => `<em class="ks" data-ks="${key}">${S.settings[key] ? '✓ vložený' : '(prázdné, nepoužije se)'}</em>`;
const modelRow = (p, label, hint) => {
  const m = MODEL_IDS[p];
  return `<div class="setrow col"><span class="st"><b>${label}</b><small>${hint}</small></span><input class="field" type="text" data-set="${m.model}" id="${m.pre}model-in" value="${esc(S.settings[m.model])}" autocomplete="off" autocapitalize="off" spellcheck="false">
          <div class="btnrow"><button class="btn sm" id="${m.pre}b-models">Načíst seznam modelů</button></div><select class="field" id="${m.pre}model-pick" hidden aria-label="Dostupné modely"></select><small id="${m.pre}model-state" class="muted"></small></div>`;
};

export function viewSettings() {
  const st = S.settings;
  const pct = Math.round((st.fontSize / DEFAULT_FONT) * 100);
  $('#app').innerHTML = `<div class="view settings">
    <header class="bar"><button class="icon-btn" id="b-back" aria-label="Zpět">${icon('back')}</button><h1>Nastavení</h1><span></span></header>
    <div class="form scroll">
      <section><h2>Vzhled</h2>
        ${sel('theme', 'Motiv', [['auto', 'Podle telefonu'], ['light', 'Světlý'], ['dark', 'Tmavý']])}
        <div class="setrow col"><span class="st"><b>Velikost písma písničky</b><small>Jde měnit i roztažením dvou prstů přímo v písničce. Výchozí je ${DEFAULT_FONT} px.</small></span>
          <div class="fsrow"><input type="range" id="fs" min="12" max="44" step="1" value="${st.fontSize}"><output id="fs-out">${st.fontSize} px (${pct} %)</output><button class="btn sm" id="fs-reset">Výchozí</button></div></div>
        ${sel('notation', 'Zobrazení akordů', [['cz', 'České (H, B)'], ['int', 'Mezinárodní (B, Bb)']], 'Jak se akordy ukazují v písničkách.')}
        ${sel('defaultSrcNotation', 'Nejasné „B“ v importu', [['cz', 'Je to B (Bb)'], ['int', 'Je to H (B dur)']], 'Když v textu není ani H, ani Bb, nejde poznat, co „B“ znamená.')}
      </section>
      <section><h2>Zjednodušení hmatů</h2>
        <p class="hint">Tlačítko „Snadné“ v písničce najde nejlehčí hmaty. Tady určíš, čím k tomu smí sáhnout.</p>
        ${sw('simplifyCapo', 'Smí použít kapodastr')}
        ${sw('simplifyTranspose', 'Smí změnit tóninu', 'Posune celou písničku výš nebo níž.')}
        ${sel('simplifyLevel', 'Zjednodušení akordů', [[1, 'Střední (ponechá 7 a m7)'], [2, 'Maximální (jen dur a moll)']])}
        <p class="hint">Když nepovolíš nic z toho, zjednodušují se jen samotné akordy (např. Cmaj7 → C).</p>
      </section>
      <section><h2>Hledání a obrazovka</h2>
        ${sw('fullTextSearch', 'Hledat i v textu písní', 'Hledá slova a věty, ne jen názvy.')}
        ${sw('keepAwake', 'Nevypínat displej v písničce')}
      </section>
      <section><h2>Rozpoznávání textu z fotek</h2>
        ${sel('ocrMode', 'Čtení fotek a skenů', [['offline', 'Offline v telefonu (výchozí)'], ['ai', 'Pomocí AI (přesnější)']], 'AI poznáte název a autora, vynechá noty a ruční poznámky a zvládne i složitější stránky. Potřebuje internet a vlastní API klíč.')}
        ${sel('aiProvider', 'Hlavní AI', [['openai', 'ChatGPT (OpenAI)'], ['gemini', 'Gemini (Google)'], ['anthropic', 'Claude (Anthropic)']], 'Použije se jako první. Fotka se pošle jen té AI, které tu vložíš klíč.')}
        ${sw('aiFallback', 'Při vyčerpaném limitu přepnout na další AI', 'Když hlavní AI hlásí vyčerpaný limit nebo kredit (nebo nejde klíč či model), aplikace sama zkusí další, která má tady vložený klíč: nejdřív Gemini, pak ChatGPT, pak Claude. Fotka stránky se pak pošle i jí.')}
        <label class="setrow col"><span class="st"><b>API klíč ChatGPT ${ks("openaiKey")}</b><small>Klíč vytvoříš na platform.openai.com v sekci API keys. Předplatné ChatGPT Plus se na API nevztahuje, API se platí zvlášť předplaceným kreditem. Klíč zůstává jen v tomhle telefonu a posílá se jen na api.openai.com.</small></span><input class="field secret" type="text" data-set="openaiKey" name="openaiKey-nosave" inputmode="text" value="${esc(st.openaiKey)}" placeholder="sk-…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        ${modelRow('openai', 'Model ChatGPT', 'Pokud AI hlásí, že model neexistuje, načti seznam a vyber jiný. Tlačítko zároveň ověří, že klíč funguje.')}
        <label class="setrow col"><span class="st"><b>API klíč Gemini ${ks("geminiKey")}</b><small>Klíč vytvoříš na aistudio.google.com (Get API key). Gemini má bezplatnou úroveň s limity podle modelu, ty vidíš v AI Studiu. Jak Google nakládá s daty na bezplatné úrovni, si přečti v jeho podmínkách, posílají se tam fotky stran. Klíč zůstává jen v tomhle telefonu a posílá se jen na generativelanguage.googleapis.com.</small></span><input class="field secret" type="text" data-set="geminiKey" name="geminiKey-nosave" inputmode="text" value="${esc(st.geminiKey)}" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        ${modelRow('gemini', 'Model Gemini', 'Když model nefunguje, načti seznam a vyber jiný.')}
        <label class="setrow col"><span class="st"><b>API klíč Claude ${ks("anthropicKey")}</b><small>Klíč vytvoříš na console.anthropic.com. Zůstává jen v tomhle telefonu a posílá se jen na api.anthropic.com.</small></span><input class="field secret" type="text" data-set="anthropicKey" name="anthropicKey-nosave" inputmode="text" value="${esc(st.anthropicKey)}" placeholder="sk-ant-…" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label class="setrow col"><span class="st"><b>Model Claude</b></span><input class="field" type="text" data-set="anthropicModel" value="${esc(st.anthropicModel)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        ${sel('chordStyle', 'Styl čtení akordů', [['coords', 'Nový (s polohou, doporučeno)'], ['classic', 'Starý (jen text)']], 'Nový: AI u každého notového řádku vrátí i polohu akordů a slabik a aplikace je spáruje sama; fotka se před odesláním narovná. Starý: AI akordy do textu zapíše sama, bez polohy. Když se ti nový nebude dařit, zkus starý a porovnej.')}
        ${sw('removeRed', 'Ignorovat červené psaní', 'Před čtením (offline i AI) se z fotky smaže vše červené, třeba ručně dopsané akordy. Vypni, pokud máš tištěné červené akordy nebo nadpisy.')}
        ${sw('aiWifiOnly', 'AI jen přes Wi-Fi', 'Fotky se neodešlou přes mobilní data.')}
        <div class="setrow col"><span class="st"><b>Offline čtení fotek</b><small id="ocr-state">Při prvním použití se potřebné soubory načtou a uloží do telefonu. Můžeš je stáhnout hned, dokud jsi na Wi-Fi.</small></span><button class="btn" id="b-warm">Připravit offline rozpoznávání</button></div>
      </section>
      <section><h2>Data</h2>
        <p class="hint" id="data-info"></p>
        <div class="btnrow"><button class="btn" id="b-export">Uložit zálohu do souboru</button><button class="btn" id="b-import">Obnovit ze zálohy</button></div>
        <p class="hint">Písničky jsou jen v tomhle telefonu (v prohlížeči Chrome pro tuhle aplikaci). Pokud smažeš data Chromu nebo aplikaci odinstaluješ, zmizí. Proto občas ulož zálohu.</p>
        <button class="btn danger" id="b-wipe">Smazat všechny písničky</button>
      </section>
      <section><h2>O aplikaci</h2><p class="hint">Zpěvník ${APP_VERSION}. Všechno běží v telefonu, nic se nikam neposílá, pokud sám nezapneš AI.</p></section>
    </div>
  </div>`;

  $('#b-back').onclick = () => back({ v: 'library', folder: null });

  const apply = (key, value) => {
    saveSettings({ [key]: value });
    S.settings[key] = value;
    if (key === 'theme') applyTheme();
  };
  document.querySelectorAll('[data-set]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.set;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (['simplifyLevel'].includes(key)) v = Number(v);
      if (typeof v === 'string' && ['openaiKey', 'openaiModel', 'anthropicKey', 'anthropicModel', 'geminiKey', 'geminiModel'].includes(key)) v = v.trim();
      apply(key, v);
      const st2 = document.querySelector(`[data-ks="${key}"]`);
      if (st2) st2.textContent = v ? '✓ vložený' : '(prázdné, nepoužije se)';
      if (key === 'notation') for (const s of S.songs) s._info = undefined;
    });
  });
  const fs = $('#fs');
  const out = $('#fs-out');
  const showFs = () => { out.textContent = `${S.settings.fontSize} px (${Math.round((S.settings.fontSize / DEFAULT_FONT) * 100)} %)`; };
  fs.addEventListener('input', () => { apply('fontSize', Number(fs.value)); showFs(); });
  $('#fs-reset').onclick = () => { apply('fontSize', DEFAULT_FONT); fs.value = DEFAULT_FONT; showFs(); toast('Velikost písma vrácena na výchozí'); };

  for (const [p, listFn] of [['openai', listOpenAiModels], ['gemini', listGeminiModels]]) {
    const m = MODEL_IDS[p];
    $(`#${m.pre}b-models`)?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      const state = $(`#${m.pre}model-state`);
      b.disabled = true;
      state.textContent = 'Načítám…';
      try {
        const list = await listFn(S.settings[m.key]);
        const pick = $(`#${m.pre}model-pick`);
        pick.innerHTML = list.map((x) => `<option ${x === S.settings[m.model] ? 'selected' : ''}>${esc(x)}</option>`).join('');
        pick.hidden = !list.length;
        pick.onchange = () => { $(`#${m.pre}model-in`).value = pick.value; apply(m.model, pick.value); };
        state.textContent = list.length ? `Klíč funguje. Dostupných modelů: ${list.length}. Vyber ten, který chceš použít.` : 'Klíč funguje, ale žádný vhodný model jsem nenašel.';
      } catch (err) {
        state.textContent = err.message || 'Nepovedlo se.';
      }
      b.disabled = false;
    });
  }

  $('#b-warm').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    const state = $('#ocr-state');
    state.textContent = 'Stahuji…';
    try {
      await warmUpOcr((m) => { if (m.status) state.textContent = m.status + (m.progress ? ` ${Math.round(m.progress * 100)} %` : ''); });
      state.textContent = 'Hotovo. Rozpoznávání textu teď funguje i bez internetu.';
    } catch (err) {
      state.textContent = 'Nepovedlo se: ' + (err.message || err);
    }
    b.disabled = false;
  };

  const info = async () => {
    const n = S.songs.length;
    let persisted = '';
    try { if (navigator.storage?.persisted) persisted = (await navigator.storage.persisted()) ? ' Úložiště je chráněné před automatickým mazáním.' : ' Úložiště zatím není označené jako trvalé.'; } catch { /* nic */ }
    $('#data-info').textContent = `V aplikaci: ${plural(n, 'písnička', 'písničky', 'písniček')}, ${plural(S.folders.length, 'složka', 'složky', 'složek')}.${persisted}${S.persistent ? '' : ' Pozor: úložiště teď není dostupné, písničky se neuloží!'}`;
  };
  info();

  $('#b-export').onclick = async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `zpevnik-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Záloha uložena');
  };
  $('#b-import').onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      try {
        const data = JSON.parse(await inp.files[0].text());
        const r = await db.importAll(data);
        await loadData();
        toast(`Obnoveno: ${plural(r.songs, 'písnička', 'písničky', 'písniček')}, ${plural(r.folders, 'složka', 'složky', 'složek')}`);
        info();
      } catch (err) { toast(err.message || 'Zálohu se nepovedlo přečíst', 5000); }
    };
    inp.click();
  };
  $('#b-wipe').onclick = async () => {
    if (!(await confirmDialog('Opravdu smazat všechny písničky a složky? Nejde to vrátit. Zvaž nejdřív uložení zálohy.', { ok: 'Smazat vše', danger: true }))) return;
    // seznam v paměti se vyprázdní hned: zpožděné ukládání stavu písně (např. tónina) by jinak mohlo smazanou písničku vrátit
    S.songs = [];
    S.folders = [];
    try { await db.wipe(); } finally { await loadData(); }
    toast('Všechno smazáno');
    info();
  };
}
