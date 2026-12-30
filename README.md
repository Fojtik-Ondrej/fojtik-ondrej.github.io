# Zpěvník

Aplikace pro hraní písniček s akordy na kytaru. Běží v telefonu jako normální aplikace (PWA), všechno ukládá jen do telefonu a funguje i bez internetu.

## Co umí

- **Import**: foto z fotoaparátu, obrázek, PDF (i naskenované), Word (.docx), textový soubor, ChordPro. Akordy se postaví nad správná slova, ručně lze opravit.
- **Tónina**: v horní liště −/+ od původní tóniny, klepnutím na název tóniny vybereš tóninu přímo. Všechny akordy v písničce se přepočítají.
- **Kapodastr**: −/+ na pražec. Akordy se upraví na hmaty, které se s kapodastrem hrají.
- **Hmat akordu**: dvojité klepnutí na akord ukáže diagram. Šipkami nebo přejetím prstu přepínáš mezi více polohami.
- **Snadné hmaty**: tlačítko najde nejlehčí způsob, jak písničku zahrát. V Nastavení určíš, jestli smí použít kapodastr, změnu tóniny, nebo nic z toho (pak jen zjednoduší akordy).
- **Složky a podsložky**, filtrování podle tóniny, řazení, hledání v názvech a volitelně i v textu písní.
- **Automatický posun**, nastavitelná rychlost, nevypínání displeje.
- **Velikost písma**: roztažením dvou prstů. Vpravo dole je vidět procento oproti původní velikosti, klepnutím se vrátí na 100 %.
- **Tmavý režim**, české (H, B) i mezinárodní (B, Bb) označení akordů.
- **Čtení textu**: offline v telefonu (výchozí), nebo volitelně přes AI: **ChatGPT** (výchozí volba) nebo **Claude**, s vlastním API klíčem, jen přes Wi-Fi.
- **Chytré čtení stránky s notami**: AI pozná název a autora, vynechá noty a ručně dopsané poznámky, repetice napíše jen jednou a „Capo 2“ uloží do poznámky (kapodastr se sám nenastaví).
- **B/H**: aplikace sama rozpozná, jestli „B“ v písničce znamená Bb, nebo H (podle toho, které akordy k sobě sedí).

## Jak to dostat do telefonu

Aplikace je sada souborů, která musí ležet na internetu (jen jako „stránka“, aby ji Chrome v telefonu mohl nainstalovat). Nejjednodušší je GitHub Pages, je zdarma. GitHub ale není nutný, viz „Bez GitHubu“ níže.

### Přes GitHub Pages (asi 5 minut)

1. Na [github.com](https://github.com) klikni vpravo nahoře na **+ → New repository**. Název dej třeba `zpevnik`, nastav **Public** a klikni **Create repository**.
   (Veřejný repozitář je v pořádku. Obsahuje jen aplikaci, tvoje písničky zůstávají v telefonu.)
2. Na stránce repozitáře klikni na **uploading an existing file**.
3. Rozbal ZIP a **přetáhni do okna prohlížeče všechno, co je uvnitř složky `zpevnik`** (soubor `index.html` a složky `js`, `css`, `icons`, `vendor`, ...). `index.html` musí být přímo v kořeni repozitáře, ne v podsložce.
4. Počkej, až se všechno nahraje, a dole klikni **Commit changes**.
5. Otevři **Settings → Pages**. U **Branch** vyber `main` a složku `/ (root)`, klikni **Save**.
6. Za minutu až dvě se nahoře objeví adresa `https://TVOJE-JMENO.github.io/zpevnik/`. Otevři ji.

### Bez GitHubu (ještě rychlejší)

Otevři [app.netlify.com/drop](https://app.netlify.com/drop), přetáhni tam rozbalenou složku `zpevnik` a dostaneš adresu aplikace. Funguje to bez nahrávání na GitHub.

### Instalace do telefonu

1. V telefonu otevři adresu aplikace v **Chromu**.
2. Klepni na **⋮ → Nainstalovat aplikaci** (nebo **Přidat na plochu**).
3. Na ploše bude ikona Zpěvníku. Otevře se na celou obrazovku jako normální aplikace.
4. Poprvé otevři aplikaci s internetem. Pak funguje i bez něj.
5. Dokud jsi na Wi-Fi, otevři **Nastavení → Připravit offline rozpoznávání**. Tím se do telefonu stáhne čtení textu z fotek.

> **Adresu aplikace pak neměň.** Písničky jsou v telefonu uložené k této adrese. Kdybys ji změnil (jiný název repozitáře apod.), začne aplikace s prázdnou knihovnou. Pro takový případ je v Nastavení záloha do souboru a obnovení ze zálohy.

### Aktualizace

Nové soubory prostě nahraj do repozitáře přes **Add file → Upload files** (stejné názvy se přepíšou). Aplikace si novou verzi načte při dalším spuštění s internetem. Písničky zůstanou.

### Opravdový soubor APK (nepovinné)

Adresu aplikace zadej na [pwabuilder.com](https://www.pwabuilder.com), vytvoří z ní balíček pro Android. PWA nainstalovaná přes Chrome se ale chová stejně a nemusíš nic povolovat.

## Rady k fotkám a importu

- Foť rovně, při dobrém světle, tak aby text vyplnil celý záběr. Čím víc textu na fotce, tím lépe.
- **Tištěný text** se čte dobře. **Ručně psané poznámky** offline téměř nepřečte, na ty zapni AI (viz níž) nebo je v editoru opiš.
- **Fotka na boku?** V editoru otevři „Původní fotka“, klepni na „↻ Otočit“ a dole zvol „Přečíst znovu“ (offline, nebo AI).
- Po každém importu se otevře editor. Zkontroluj hlavně akordy a jejich zarovnání nad slabikami. Karta **Náhled** ukáže výsledek, jak ho uvidíš při hraní.
- **Word**: pokud je v dokumentu akord nad slovy zarovnaný mezerami v písmu s pevnou šířkou (Courier), přenese se přesně. V jiných písmech se akordy mohou posunout a je potřeba je opravit v editoru.
- Zápis v textu lze psát i takto: `Pod [Am]mostem [G]stál`.

## Řešení problémů

- **Nenabízí se instalace**: použij Chrome, ne jiný prohlížeč, a stránka musí běžet přes `https://`.
- **Čtení fotek nefunguje bez internetu**: otevři Nastavení → Připravit offline rozpoznávání (jednou, na Wi-Fi).
- **Něco se zasekne po aktualizaci**: zavři aplikaci úplně a otevři ji znovu.
- **Písničky zmizely**: pokud jsi mazal data prohlížeče nebo změnil adresu aplikace, obnov je z uložené zálohy.

## Jak to funguje uvnitř

Žádný build, žádné závislosti pro běh. Čistý HTML/CSS/JS, uložení v IndexedDB, offline pomocí service workeru. Jen knihovny ve složce `vendor/` (viz `THIRD_PARTY.md`).

Testy pro vývoj: `node --test tests/*.test.mjs` (ve vývojové kopii, nejsou součástí tohoto balíčku).


## AI (ChatGPT, Gemini nebo Claude)

1. V Nastavení → Rozpoznávání textu z fotek zvol „Pomocí AI“ a vyber hlavní AI (výchozí je ChatGPT).
2. **ChatGPT**: klíč vytvoř na platform.openai.com v sekci API keys. Předplatné ChatGPT Plus na API neplatí, API se platí zvlášť předplaceným kreditem. **Gemini**: klíč zdarma na aistudio.google.com (Get API key), má bezplatnou úroveň s limity. **Claude**: klíč z console.anthropic.com.
3. Klíče můžeš vložit všechny najednou. Zůstávají jen v tvém telefonu a posílají se jen na api.openai.com, generativelanguage.googleapis.com, resp. api.anthropic.com.
4. **Automatické přepnutí** (zapnuté ve výchozím stavu): když hlavní AI hlásí vyčerpaný limit nebo kredit (nebo nejde klíč, model či služba), aplikace sama zkusí další AI s vloženým klíčem, v pořadí Gemini, ChatGPT, Claude. Vyčerpanou AI pak chvíli přeskakuje, aby neztrácela čas. Při importu zpěvníku se v souhrnu ukáže, kolik stran četla která AI.
5. U ChatGPT a Gemini klepni na „Načíst seznam modelů“: ověří se, že klíč funguje, a vybereš model, který tvůj účet má. Pokud AI hlásí „model neexistuje“, vyber jiný.
5. Fotka se do AI odešle jen když ji nahraješ s volbou „Pomocí AI“. Volba „jen přes Wi-Fi“ je ve výchozím stavu zapnutá.
6. Výsledek vždy zkontroluj, AI se může splést (hlavně u ručního písma).

## Celý zpěvník z PDF

1. Klepni na **+** → **Celý zpěvník z PDF**, vyber PDF.
2. Zvol složku (výchozí je nová složka podle názvu souboru) a které strany číst. Doporučuju nejdřív **1-6**, zkontrolovat výsledek a teprve pak pustit zbytek.
3. Každá strana se pošle AI jako obrázek, takže funguje i u skenů a smíšených PDF. AI pozná, kde písně začínají, i když jsou na straně dvě, a spojí písně, které pokračují na další straně.
4. Názvy se berou z obsahu zpěvníku (pokud ho PDF má), číslo písně se do názvu nedává. Najdeš ho v podtitulku („č. 47“) a jde podle něj hledat.
5. Všechno se ukládá průběžně. Když import přerušíš nebo se zastaví, při dalším spuštění stejného PDF aplikace nabídne pokračování od další strany a už uložené písně nezdvojí.
6. Co si AI není jistá (chybí název nebo akordy, nečitelné místo, podezřelé číslo), má v seznamu značku ⚠. Zapni filtr „Ke kontrole“, v písničce je důvod a tlačítko „V pořádku“.
7. Nepovedené strany (výpadek sítě a podobně) uvidíš v souhrnu s tlačítkem „Zkusit nepovedené“. Souhrn také napíše, které písně z obsahu se nenašly.

Čtení stojí z tvého API kreditu jedno volání na stranu.

### Čtení na pozadí

- Čtení zpěvníku neblokuje aplikaci. Nahoře je lišta „Čtu zpěvník: 23 z 127 stran (18 %)“ s křížkem pro zrušení (zeptá se, jestli opravdu; už uložené písně zůstanou). Mezitím můžeš aplikaci normálně používat, písně se objevují v seznamu.
- Najednou běží jen jedno čtení zpěvníku.
- Po dokončení nebo zastavení se lišta změní (tlačítko **Souhrn**) a, pokud jsi povolil oznámení a aplikace není na obrazovce, přijde oznámení.
- Čtení běží, dokud je aplikace spuštěná, i když přepneš do jiné aplikace. Android ale může Chrome po delší době v pozadí uspat nebo vypnout. Rozečtená PDF a průběh se proto ukládají do telefonu: když se čtení přeruší, lišta při dalším otevření nabídne **Pokračovat** od místa, kde skončilo, bez nového výběru souboru.
- Záruku „poběží celou noc se zhasnutým displejem“ webová aplikace dát nemůže. Nejjistější je nechat telefon na Wi-Fi, zapnutý a aplikaci otevřenou.

## Co je nového ve verzi 1.9

- **Polohu slabik už nehádá AI, měří ji čtečka (OCR).** AI akordy čte dobře, ale polohy slabik si odhadovala a po prvním slově se rozjížděla. Teď AI vrátí jen čistý text a akordy (název a poloha x, y). Slova a jejich přesné polohy změří offline čtečka přímo z obrázku (běží současně s AI, jen když je zapnutý nový styl čtení akordů).
- **Akord patří řádku POD ním.** Akord nad osnovou i akord mezi řádkem textu a další osnovou patří textu pod osnovou, ke které je blíž shora. Svislou polohu akordů v jednom řádku aplikace sjednotí a upřesní podle akordů, které přečetla čtečka.
- **Levý okraj akordu.** Široké akordy (Cmaj7, D/G, Ami7) lidé zarovnávají levým okrajem se začátkem slabiky. Aplikace s tím počítá, proto se nepřilepí o slabiku dál. Akord mezi slovy se přiřadí slabice za ním (stojí před slovem), akord za koncem textu skončí na konci řádku.
- **Záloha, když poloha nevyjde.** Když se text nepodaří spárovat s řádky z obrázku (nebo čtečka neběží), aplikace stejnou fotku nebo stranu pošle AI ještě jednou ve starém stylu (akordy rovnou v textu) a písnička dostane značku ke kontrole.
- **Akordy v kulatých závorkách** jako (g) nebo (e) se zapíšou bez závorek (Gmi, Emi).
- **Narovnání fotky** a nastavení **Styl čtení akordů** zůstávají. Starý styl je pořád k dispozici.

## Co bylo ve verzi 1.8

- Jednotné kratší pokyny pro AI a ladění pro Gemini Lite, Gemini jako výchozí AI, narovnání fotky podle linek osnovy a první verze polohy akordů. Přepínač **Styl čtení akordů** v Nastavení.

## Co je nového ve verzi 1.7

- **Pečlivější čtení akordů z not.** AI dostala postup osnova po osnově: nejdřív najít všechny akordy nad osnovou, pak přiřadit každý ke slabice podle svislé čáry. Akord úplně na začátku osnovy patří k řádku pod ní, ne k předchozímu. Akord bez slabiky pod sebou (pauza, mezihra) jde na konec řádku téže osnovy. Jedna osnova je jeden řádek.
- **Kontrola počtu akordů.** AI před textem vypíše akordy každé osnovy zvlášť. Aplikace je porovná s akordy v textu a když něco chybí nebo přebývá, písnička dostane značku ke kontrole („chybí: fis, h, D7“).
- **Přenos akordů do dalších slok chytřeji.** Když mají sloky stejný počet řádků a podobný počet slabik, jde se po řádcích (začátek řádku k začátku, konec ke konci). Jinak se srovná celá sloka podle poměru slabik. Akord, který stál na začátku slova, se přisadí na nejbližší začátek slova, takže skoro nevznikají akordy uprostřed slov.
- **Opravené pomlčky a háčky.** „bojuj--te“, „bojuj - te“, „slá- -vu“ a „nepros - te“ se spojí do celých slov. Apostrof z tisku se změní na háček: „pohled'te“ je „pohleďte“, „at'“ je „ať“.

## Co je nového ve verzi 1.6

- **Smazat složku i s písničkami.** V nabídce složky (tři tečky) je nová položka „Smazat složku i s písničkami“. Smaže i podsložky. Před smazáním ukáže počet písní, u 10 a víc písní se zeptá podruhé. Starší „Smazat složku“ dál přesouvá obsah o úroveň výš. Po smazání zpěvníku se zapomene i průběh jeho čtení, takže ho jde načíst znovu od první strany.
- **Akordy ve slokách spočítá aplikace, ne AI.** AI teď sloky mimo noty přepíše jen jako slova. Akordy z 1. sloky se do dalších slok přenesou podle řádků a slabik, tedy na stejná místa melodie. Když se sloka liší počtem řádků nebo slabik, písnička dostane značku ke kontrole. U už uložených písní s chybnými akordy v dalších slokách pomůže v editoru tlačítko „Akordy z 1. sloky do dalších slok“.
- **Fis je F#, ne F#mi.** Velké písmeno je dur (Fis, Cis, Es, As), malé moll (fis).
- **Jednopísmenná slova** (k, s, v, z…) mají v pokynech pro AI výslovně zakázáno se lepit k dalšímu slovu („k nebi“, ne „knebi“). Jistotu to nedává, AI to může občas udělat dál, a pak se to opraví v editoru.
- **Přebal, titulní strana a obsah** ve zpěvníku z PDF se nečtou jako písně. Obsah se použije k doplnění názvů. Když AI i tak z přebalu vrátí „písničku“ bez akordů, zahodí se.
- **Řazení podle poznámky.** V seznamu přibylo řazení „Podle poznámky“: poznámky začínající číslem („č. 2“, „10.“) jdou podle čísla, pak ostatní abecedně, písně bez poznámky na konec. V řádku je pak poznámka vidět a hledání ji prohledává.

## Co je nového ve verzi 1.5

- **Krátký limit se přečká sám.** Když AI napíše „limit vyčerpán, zkus za 47 s“, aplikace počká a pokračuje sama. Platí to pro čekání do 2 minut (typicky minutový limit zdarma u Gemini). V horní liště pak vidíš „Čekám na limit Gemini (ještě N s)“. Delší čekání (hodiny, dny, došly kredity) čtení jako dřív zastaví, uloží, co stihlo, a nabídne pokračování nebo přepnutí na další AI.
- **Písně bez názvu.** Když píseň nemá název (nebo je název vytištěný jen jako první slova prvního řádku), aplikace jako název použije první 3 až 5 slov textu podle smyslu, např. „Rok za rokem“. Takový název nemá značku ke kontrole, jde to přepsat v editoru.
- **Akordy nad každou slokou.** AI má akordy psát nad všechny sloky. Sloky mimo notový záznam (jen text) se pokusí doplnit podle sloky z not. Doplněné akordy jsou odhad, proto je v písni poznámka ke kontrole. Když sloka přesto zůstane bez akordů, dostane píseň značku „Ve sloce N chybí akordy“.
- **Akord v závorce je volitelný.** `(g)` se zapíše jako `Gmi`, `(D)` jako `D`. Malé písmeno znamená moll.

## Co je nového ve verzi 1.4

- Čtení zpěvníku běží na pozadí: lišta nahoře s procenty a křížkem, aplikace jde mezitím používat, po dokončení oznámení, po přerušení nabídka pokračování (viz „Čtení na pozadí“).
- Gemini se kvůli chvilkovému přetížení (chyba 503) už hned nevzdává: zkusí to několikrát znovu a až potom se přepne na jinou AI.
- U každého klíče je vidět, jestli je vyplněný. AI bez klíče se nepoužije ani jako záloha. Pole s klíči už Chrome nenabízí jako hesla.
- Databáze v telefonu má novou verzi (kvůli uloženému rozečtenému PDF). Písničky zůstávají.
- Oprava: seznam písní se při čtení na pozadí obnovuje; úpravy písně, které uděláš během čtení, se už nepřepíšou doplněním názvu na konci.

## Co je nového ve verzi 1.3

- Třetí AI: Gemini od Googlu (má bezplatnou úroveň).
- Všechny klíče se dají mít uložené najednou. Když hlavní AI dojdou tokeny nebo kredit, čtení pokračuje přes další, i uprostřed importu zpěvníku.
- Čekání v hlášce o limitu se přepočítá na hodiny a minuty a na dlouhé čekání se zbytečně nečeká.

## Co je nového ve verzi 1.2

- Import celého zpěvníku z PDF (viz výše).
- AI hlídá mezery ve slovech. Rozdělená slova („j e“, „siln ější“) se navíc opraví v aplikaci.
- Moll zapsaný malým písmenem (a, e, fis, h) se převede na Ami, Emi, F#mi, Hmi.
- Oprava: při úpravě uložené písničky se poznámka už neztratí.

## Co je nového ve verzi 1.1.1

- Sloky s čísly na začátku řádku se vypíšou jako „1. sloka“, „2. sloka“. Sloka, která pokračuje na další osnově, se nerozdělí.
- AI píše akordy přímo do řádku před slabiku (`[Am]slovo`). Zarovnání je tak přesnější než mezerami.
- Pomlčky mezi slabikami (Bo-že, věr-ný) se z textu mažou.
- Červené ruční psaní se před čtením z fotky smaže (offline i AI). V editoru je přepínač a náhled, v Nastavení jde vypnout.
- Řádky jako `{title: Název}` se přesunou do názvu písničky (a `{artist: …}`, `{capo: …}` do autora a poznámky).
- ChatGPT dostane vynucený platný JSON, takže se výsledek nerozbije.

## Co přinesla verze 1.1

- Volba ChatGPT / Claude (výchozí ChatGPT), každý má vlastní klíč a model.
- AI vrací název, autora, poznámku a text; vynechá noty a ruční dopsávky.
- Pole „Poznámka“ u písničky (zobrazí se pod záhlavím).
- Otočení fotky a opětovné přečtení v editoru.
- Automatické určení B/H podle harmonie.
- Když AI při importu selže, fotka zůstane v editoru.
- Aktualizace: nahraj nové soubory na GitHub a v aplikaci ji dvakrát zavři a otevři.
