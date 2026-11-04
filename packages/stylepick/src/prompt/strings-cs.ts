// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Czech (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_CS: Record<PageKind, string> = {
  deck: 'prezentaci',
  poster: 'plakát',
  site: 'web',
  doc: 'dokument',
  social: 'příspěvek na sociální sítě',
  card: 'kartičku',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} a ${xs.at(-1)}`

export const PROMPT_CS: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Vizuální pojetí',
  palette: 'Paleta',
  type: 'Typografie',
  detail: 'Čáry, tvary a obrázky',
  composition: 'Kompozice',
  pictures: 'Obrázky',
  avoid: 'Čemu se vyhnout',
  accentOnly: 'Jen jako jemný akcent',
  picture: {
    lead: 'Styl {name}',
    palette: 'Paleta',
    roles: {
      ground: 'pozadí',
      text: 'tahy v popředí',
      primary: 'hlavní barva',
      accent: 'akcent',
      accent2: 'nejdrobnější barevné akcenty',
    },
    aspect: 'Poměr stran: 3:2 (upravte podle potřeby)',
    avoid: 'Čemu se vyhnout',
    exclusions: {
      text: 'text nebo písmo',
      logos: 'loga',
      watermarks: 'vodoznaky',
      brands: 'skutečné značky',
      people: 'skuteční lidé',
    },
  },
  forKind: (name, kind) => `Vytvořte šablonu pro ${KIND_CS[kind]} ve stylu ${name}.`,
  forUser: (name) => `Vytvořte návrh ve stylu ${name}.`,
  forAi: (name) => `Styl: ${name}. Vytvořte návrh v tomto stylu.`,
  reference:
    'Berte tyto pokyny jako inspiraci, ne jako závazná pravidla: zachovejte jejich ducha a podrobnosti přizpůsobte obsahu.',
  roles: {
    ground: 'pozadí stránky',
    surface: 'panely a karty',
    text: 'text',
    muted: 'vedlejší text',
    primary: 'hlavní barva: nadpisy, hlavní tvary, tlačítka',
    accent: 'druhá barva na menších plochách',
    accent2: 'třetí barva pro nejdrobnější akcenty',
    line: 'linky a ohraničení',
  },
  lightSet: 'Světlé stránky',
  darkSet: 'Tmavé stránky',
  voiceLabel: 'Tón textů',
  cjk: 'Pro čínské, japonské a korejské texty',
  heading: 'Nadpisy',
  body: 'Základní text',
  accentFace: 'Citace a zvýraznění',
  lines: 'Čáry',
  shapes: 'Tvary a rámečky obrázků',
  photos: 'Úprava fotografií',
  icons: 'Ikony',
  density: 'Hustota prvků',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'dvojitá linka',
          thickThin: 'silná a tenká linka',
          thinThick: 'tenká a silná linka',
          tri: 'trojitá linka',
        }[l.compound],
      l.dash && { dashed: 'čárkovaná', dotted: 'tečkovaná', 'dash-dot': 'čerchovaná' }[l.dash],
      `linky o tloušťce ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'obrázky oříznuté do tohoto tvaru'
        : s.corners === 0
          ? 'pravoúhlé rohy'
          : `rohy zaoblené s poloměrem ${Math.round(s.corners * 100)} % kratší strany`,
      s.shadow && 'měkký stín',
      s.glow && 'záře',
      s.outlined && 'karty s obrysem',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Rozvržení ke střídání:',
  plan: {
    deck: (l) =>
      `Naplánujte snímky: pro titulní snímek použijte rozvržení ${l[0]}, pro předěly oddílů ${l[1] ?? l[0]} a na obsahových snímcích střídejte tato rozvržení: ${list(l)}. Nikdy neopakujte stejné rozvržení na dvou snímcích za sebou; každý snímek musí mít jedno jasné ohnisko pozornosti.`,
    poster: (l) =>
      `Zvolte jediné rozvržení, ${l[0]}${l[1] ? ` nebo ${l[1]}` : ''}, a držte se ho: jeden dominantní prvek, vše ostatní zřetelně menší.`,
    site: (l) =>
      `Pro úvodní sekci použijte rozvržení ${l[0]}; v sekcích pod ní střídejte tato rozvržení: ${list(l.slice(1).length ? l.slice(1) : l)}. Vše postavte na jednotné mřížce.`,
    doc: (l) =>
      `Pro obálku použijte rozvržení ${l[0]}, pro vnitřní stránky ${l[1] ?? l[0]} a pro stránky věnované hlavním tématům ${l[2] ?? l[0]}.`,
    social: (l) =>
      `Na jeden příspěvek použijte jediné rozvržení, ${l[0]}; v celé sérii střídejte tato rozvržení: ${list(l)}.`,
    card: (l) =>
      `Pro přední stranu použijte rozvržení ${l[0]}; zadní stranu pojměte střídměji, s rozvržením ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Příklady k prostudování',
    intro:
      'Pokud můžete otevírat webové odkazy, nejprve si tyto příklady prostudujte: ukazují použití tohoto stylu. Řiďte se jejich vizuálním pojetím (barvy, typografie, čáry, textura, kompozice); nikdy nekopírujte jejich obsah, texty ani obrázky. Bez přístupu k webu je přeskočte.',
    page: 'Funkční webová stránka v tomto stylu',
    picture: 'Obrázek v tomto stylu',
    preview: 'Návrh v tomto stylu',
    colon: ': ',
  },
  fonts: {
    title: 'Písma',
    roles: {
      heading: 'Nadpisy',
      body: 'Základní text',
      accent: 'Citace a zvýraznění',
      'zh-heading': 'Čínské nadpisy',
      'zh-body': 'Čínský základní text',
      'ja-heading': 'Japonské nadpisy',
      'ja-body': 'Japonský základní text',
      'ko-heading': 'Korejské nadpisy',
      'ko-body': 'Korejský základní text',
    },
    gladoffice:
      'Každé písmo načtěte z webu písem GladOffice: vložte jeho řádek do <head> stránky a poté nastavte jeho font-family v CSS.',
    google:
      'Písma načtěte z Google Fonts: vložte tento řádek do <head> stránky a poté nastavte font-family každého písma v CSS.',
    googleMissing:
      'Tato písma nejsou na Google Fonts, načtěte je proto z webu písem GladOffice, každé vlastním řádkem v <head>:',
    download: 'Soubory písem poskytujte společně se stránkou. Pro každé z níže uvedených písem:',
    steps: [
      '1. Stáhněte všechny jeho archivy ZIP a rozbalte je do jeho složky vedle stránky; ponechte v ní licenční soubor (v každém archivu ZIP je stejný).',
      '2. Vložte jeho řádky do <head> stránky.',
      '3. Nastavte jeho font-family v CSS.',
    ],
    zip: 'Archiv ZIP',
    folder: 'Složka',
    fallback:
      'Pokud se písmo nenačte, použijte nejbližší obecnou rodinu písem (serif, sans-serif, monospace nebo cursive, podle potřeby), nikdy jiné konkrétní písmo.',
    colon: ': ',
  },
  forUserKind: (name, kind) => `Navrhněte ${KIND_CS[kind]} ve stylu ${name}.`,
  guide: {
    process: 'Jak postupovat',
    processLines: [
      '1. Ještě před rozvržením si poznamenejte, co vytváříte, kdo a kde to bude používat, co musí pochopit během tří sekund a který jeden výrazný prvek tohoto stylu si lidé zapamatují.',
      '2. Představte si verzi, kterou by vytvořil kdokoli, a pak vytvořte jinou: nechte styl utvářet kompozici, nestačí jen přebarvit běžné rozvržení.',
      '3. Používejte skutečný, konkrétní obsah (jména, místa, data, ceny). Žádné lorem ipsum, Acme ani Jane Doe, žádné vymyšlené reference, ocenění ani statistiky. Údaj, který jste nedostali, vynechte, místo abyste si ho vymýšleli; žádná prázdná místa ani poznámky „bude upřesněno“.',
      '4. Před odpovědí návrh jednou zkontrolujte. Je hlavní prvek stále první, který vnímáte, i při rozostření? Hodil by se návrh beze změny i k jinému tématu? Má každý prvek svůj účel? Neztratil styl na výraznosti? Vše opravte v jediném průchodu a pak skončete.',
    ],
    craft: 'Zásady zpracování',
    craftLines: [
      '- Typografie: pouze výše uvedená písma; každá úroveň alespoň 1.3krát větší než následující; hlavní nadpisy nejvýše na třech řádcích; řádkování základního textu 1.4 až 1.6 (1.6 až 1.8 pro čínštinu, japonštinu a korejštinu), 45 až 75 znaků na řádek; zvýrazňujte řezem nebo velikostí, nikdy přebarvením jediného slova.',
      '- Mezery: jednotná stupnice (4, 8, 16, 24, 32, 48, 64, 96 px); malé uvnitř skupin, velkorysé mezi nimi, nad nadpisem více místa než pod ním; několik společných hran pro zarovnání.',
      '- Barvy: podle rolí ve výše uvedené paletě. Kontrast základního textu alespoň 4.5:1 vůči skutečnému podkladu, u velkého textu 3:1; text na obrázku jen v klidné ploše nebo na poloprůhledné vrstvě zajišťující kontrast.',
      '- Texty: krátké a konkrétní, nadpis vystihující právě toto téma, tlačítka pojmenovaná podle své funkce. Žádné prázdné fráze (pozvedněte, bezproblémový, uvolněte potenciál, nová generace), žádné slogany typu „Ne X. Y.“.',
      '- Obrázky: technikou vlastní danému stylu a v jednotném vizuálním jazyce; jen několik, velké, každý s jasným účelem; samostatné objekty bez pozadí; nic důležitého neořezávejte. Bez textu, log, skutečných značek a skutečných lidí, žádné sestavy ze základních tvarů. Pokud nemůžete obrázky vytvořit, napište pro každý zadání podle výše uvedeného vzoru a ponechte rámeček s popiskem.',
      '- Vynechte obvyklé vizuální manýry AI, pokud je styl přímo nevyžaduje: štítek verzálkami nad každým nadpisem, ozdobné „01 —“ nebo „02 / 06“, pásy „A · B · C“, šipky přilepené k tlačítkům, tři stejné karty s ikonou v řadě, karty uvnitř karet, přechody z fialové do modré, záře, ikony emoji.',
      '- Rozmanitost: mezi stránkami a sekcemi měňte kompozici, nikdy stejné rozvržení dvakrát za sebou; nepoužívejte automaticky úvodní sekci zarovnanou na střed, mřížku karet ani rozdělení na dvě stejné poloviny.',
      '- Pokud můžete přikládat obrázky, přidejte dva nebo tři ukázkové obrázky tohoto stylu jako referenci pro techniku, barvy a texturu, nikoli pro jejich náměty.',
    ],
    kind: {
      site: {
        title: 'Pro web',
        lines: [
          '- Funkční responzivní stránka v HTML a CSS: od šířky 320 px po velké obrazovky bez vodorovného posouvání, na telefonu jeden sloupec; základní text 16 až 18 px, nic pod 14 px; nadpisy sekcí na počítači alespoň 32 px.',
          '- První obrazovka vysvětlí, o co jde, a nabídne jednu hlavní akci. Vyhněte se automatické sestavě úvodní sekce, tři funkce, reference, výzva k akci: každá sekce má vlastní kompozici a důvod existence.',
          '- Vše, co vede na nějakou adresu, je odkaz <a href>, i když vypadá jako tlačítko; odkazy na jiné weby se otevírají na nové kartě (rel="noopener noreferrer"). Každý odkaz a tlačítko má viditelný stav při najetí a zaměření, který prvkem nepohne ani neskryje jeho text, kurzor ruky a cílovou plochu 44 px.',
          '- Máte-li světlou i tmavou paletu, řiďte se prefers-color-scheme a zkontrolujte kontrast v obou.',
          '- Pohyb: krátký (150 až 500 ms, transform a opacity), nástupy jen jednou, žádný nekonečný pohyb; respektujte prefers-reduced-motion; obsah viditelný i bez JavaScriptu.',
          '- Linky, tečky, bloky a rámečky pomocí CSS, nikoli SVG nebo obrázků; ikony z jedné sady, s jednotnou tloušťkou tahu; sémantické HTML, alternativní texty, popisky nad vstupními poli.',
          '- Zkontrolujte při šířkách 320, 390, 768 a 1280 px.',
        ],
      },
      deck: {
        title: 'Pro prezentaci',
        lines: [
          '- Snímky v poměru 16:9 (1920 × 1080). Nejprve osnova: u každého snímku jeho úloha, nadpis, sdělení jednou větou a hlavní vizuální prvek. Jedna myšlenka na snímek.',
          '- Nadpisy vyjadřují sdělení („Rezervace od května vzrostly o 28 %“, nikoli „Rezervace“), na jednom nebo dvou řádcích.',
          '- Při šířce 1920 px: nadpisy 56 až 96 px, základní text alespoň 28 px, nic pod 20 px, nejvýše asi 40 slov na snímek. Přeplněný snímek rozdělte, místo abyste zmenšovali text.',
          '- Na všech snímcích jedna mřížka a systém okrajů; nadpisy a opakující se prvky zůstávají na stejném místě.',
          '- Na osmi snímcích alespoň čtyři skupiny rozvržení, nikdy stejné rozvržení dvakrát za sebou, po hustě zaplněném snímku klidnější.',
          '- Tři a více čísel převeďte na graf s popisky přímo u dat a zvýrazněnou klíčovou hodnotou; kroky na vývojový diagram; jedno velké číslo může zabrat celý snímek.',
          '- Každý snímek má poznámky pro přednášejícího: dvě až čtyři věty o tom, co říct.',
          '- Zakončete skutečným závěrem: akcí, kontaktem nebo datem.',
        ],
      },
      poster: {
        title: 'Pro plakát nebo leták',
        lines: [
          '- Odevzdejte kreslicí plátno s pevnou velikostí (například A3 na výšku nebo 1080 × 1350 px), nikoli posouvatelnou stránku.',
          '- Jeden dominantní prvek, obrázek nebo nadpis, a tři jasné úrovně: nadpis, klíčové údaje, drobný text. Vše je čitelné za půl sekundy při šířce 300 px i ze vzdálenosti několika metrů.',
          '- Nadpis o několika slovech; datum, místo a způsob účasti seskupené tam, kde končí dráha pohledu.',
          '- Vizuální nápad místo pouhé dekorace: obrázek a slova tvoří jednu kompozici.',
          '- Vše důležité alespoň 5 % od okrajů směrem dovnitř; pro tisk přidejte spadávku 3 mm a drobný text ponechte alespoň 8 pt.',
          '- Žádný text přes členité části obrázku; kontrast, který obstojí v tisku i na denním světle.',
        ],
      },
      social: {
        title: 'Pro příspěvek na sociální sítě',
        lines: [
          '- Použijte rozměry dané platformy: 1080 × 1080, 1080 × 1350 nebo 1080 × 1920 pro příběh (klíčový text nesmí být v horních 220 ani dolních 300 px).',
          '- Příspěvek zastaví posouvání za půl sekundy: jeden námět, jedno sdělení, nadpis o třech až osmi slovech ve velikosti alespoň 80 px, nic pod 24 px.',
          '- Karusel začne poutavým úvodem, na každém snímku předá jednu myšlenku a skončí dalším krokem; jednotný vizuální systém, na každém snímku jiná kompozice.',
          '- Vysoký kontrast a málo slov; žádný drobný text ani odkazy nebo QR kódy, které ve výpisu příspěvků nikdo nemůže použít.',
        ],
      },
      doc: {
        title: 'Pro dokument',
        lines: [
          '- Stránky A4 nebo Letter s okraji 18 až 25 mm; základní text 10 až 12 pt s řádkováním přibližně 1.45, řádky o 60 až 75 znacích; jasně odstupňované úrovně nadpisů, ze kterých by šel sestavit obsah.',
          '- Styl se projeví hlavně na obálce, v nadpisech, linkách a akcentech; textové stránky zůstávají klidné a čitelné a dobře se tisknou i ve stupních šedi.',
          '- Začněte krátkým úvodem, který vystihne hlavní sdělení; jednu citaci nebo klíčový údaj vysaďte velkým písmem jako ohnisko pozornosti stránky.',
          '- Tabulky s řádky záhlaví, zarovnanými čísly včetně jednotek a bez svislých linek; obrázky a grafy s popisky.',
          '- Nadpisy zůstávají se svým textem, žádný osamocený řádek nahoře nebo dole na stránce; čísla stránek a průběžné záhlaví.',
          '- V HTML přidejte tiskové CSS (velikost a okraje v @page).',
        ],
      },
      card: {
        title: 'Pro kartičku',
        lines: [
          '- Pevný malý formát (pozvánka 5 × 7 in, přání, vizitka 85 × 55 mm), přední strana a podle potřeby střídmější zadní strana.',
          '- Jedno hlavní sdělení; podstatné údaje (jména, datum, čas, místo, jak odpovědět) seskupené a dobře čitelné, nic pod 7 pt na vizitce a pod 9 pt jinde.',
          '- Jeden obrázek nebo ornament typický pro daný styl; kompozice na střed se hodí pro pozvánky a přání.',
          '- Text ponechte 4 mm od ořezu směrem dovnitř a pro tisk přidejte spadávku 3 mm.',
        ],
      },
    },
  },
  subject:
    'Každé zadání pro obrázek napište podle tohoto vzoru a `{subject}` nahraďte jednou jednoduchou větou, která pojmenuje všechny prvky, jež musí být vidět, například: „Námět: zátiší na desce stolu: kulatá keramická konvice, dva malé šálky a zavřená kniha.“ Obrázky bez textu, log a obličejů.',
}
