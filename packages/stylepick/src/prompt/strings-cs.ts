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
  designmd: {
    title: '{name} — designový systém',
    intro:
      'Toto je designový systém celého projektu. Každá obrazovka, stránka i dokument v něm se řídí tímto souborem: používejte pouze tyto tokeny a pravidla a nikdy nevymýšlejte nové barvy, písma, velikosti ani efekty.',
    colours: 'Barevné tokeny',
    lightScheme: 'Světlé schéma',
    darkScheme: 'Tmavé schéma',
    oneScheme: 'Tento styl má jen jedno schéma: tyto barvy ponechte i v tmavém režimu.',
    tokens: {
      bg: 'pozadí stránky',
      surface: 'panely, karty a vstupní pole',
      text: 'základní text a nadpisy',
      'text-muted': 'vedlejší text',
      primary: 'hlavní barva: primární tlačítka, hlavní tvary, odkazy tam, kde to kontrast dovolí',
      secondary: 'druhá barva na menších plochách',
      accent: 'třetí barva pro nejdrobnější akcenty',
      border: 'linky a ohraničení',
      'on-primary': 'text a ikony na hlavní barvě',
    },
    css: 'Vždy je používejte jako vlastní vlastnosti CSS, nikdy jako pevné hodnoty v komponentách:',
    pass: 'Dvojice textu, které splňují AA (4.5:1); text používejte jen v těchto dvojicích:',
    pair: '{fg} na {bg}: {ratio}:1',
    typography: 'Typografie',
    families: 'Pro veškerý text používejte tyto rodiny písem:',
    scale:
      'Typografická škála: poměr {ratio} při základním textu 16 px. Používejte pouze tyto velikosti:',
    scaleHead: '| Úroveň | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Nadpis 1',
      h2: 'Nadpis 2',
      h3: 'Nadpis 3',
      h4: 'Nadpis 4',
      body: 'Základní text',
      small: 'Malý',
      caption: 'Popisek',
    },
    weights: 'Tloušťky: nadpisy {heading}, základní text {body}, zdůraznění {bold}.',
    accentWeight: 'Citace a zvýraznění: tloušťka {accent}.',
    leading:
      'Výška řádku: nadpisy {heading}, základní text {body}, základní text v čínštině, japonštině a korejštině {cjk}.',
    space: 'Mezery, tvar a hloubka',
    spacing:
      'Škála mezer; základní krok je {base} px. Každý okraj, mezera a vnitřní odsazení je jedním z těchto kroků:',
    corners: 'Rohy: malé {sm}, střední {md}, velké {lg}, plně zaoblené {full}.',
    pillCorners:
      'Tlačítka, vstupní pole a štítky jsou plně zaoblené; karty a dialogy používají velký roh.',
    border: 'Ohraničení: {border}.',
    noBorder: 'Ohraničení: žádné; plochy oddělujte barvou povrchu a mezerou.',
    shadows: 'Stíny: {one} pro vyvýšené prvky, {two} pro dialogy a nabídky.',
    noShadow: 'Stíny: žádné; hloubka vzniká jen barvou a ohraničením.',
    rules: 'Linky: {name} ({detail}).',
    surface: 'Povrchy: ploché výplně.',
    glass:
      'Povrchy: průsvitné panely nad rozostřeným pozadím (`backdrop-filter: blur(16px)`), s ohraničením jako světelným odleskem.',
    texture: 'Textura: {texture}, pouze nad pozadím stránky, nikdy pod malým textem.',
    components: 'Komponenty',
    componentsIntro:
      'Každý ovládací prvek sestavte z výše uvedených tokenů. Každý ovládací prvek má tyto stavy:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Aktivní (stisknutý): {active}.',
      focus: 'Focus-visible: {focus}; nikdy jej neodstraňujte.',
      disabled: 'Zakázaný: {disabled}; bez hoveru.',
      selected: 'Vybraný: {selected}.',
    },
    parts: {
      primary: 'Primární tlačítko',
      secondary: 'Sekundární tlačítko',
      ghost: 'Ghost tlačítko',
      input: 'Vstupní pole a výběry',
      card: 'Karty',
      nav: 'Navigační lišta',
      chip: 'Štítky a čipy',
      link: 'Odkazy',
      table: 'Tabulky',
      dialog: 'Dialogy',
      icons: 'Ikony',
    },
    layout: 'Rozvržení a responzivita',
    patterns: 'Používejte tyto vzory stránek a střídejte je stránku od stránky:',
    grid: 'Mřížka: 12 sloupců s mezerou {gutter} px; obsah nejvýše {max} px široký, vystředěný.',
    breakpoints: 'Zlomové body:',
    steps: {
      small:
        'Pod 640 px: jeden sloupec; každý nadpis se zmenší o jednu úroveň; boční okraje {margin} px.',
      medium: 'Od 640 do 1023 px: až 6 sloupců; navigace se sbalí do tlačítka nabídky.',
      large: 'Od 1024 do 1279 px: 12 sloupců a plná navigační lišta.',
      wide: '1280 px a více: obsah zůstává na {max} px; roste jen prostor kolem něj.',
    },
    pictures: 'Obrázky',
    photos: 'Úprava fotografií: {photos}.',
    frames: 'Rámečky: {name} ({detail}).',
    pattern: 'Zadání pro model obrázků; {subject} nahraďte tím, co obrázek zobrazuje:',
    materials: 'Další materiály',
    slides:
      'Snímky: 1920 × 1080 px; titulky {title} px (Nadpis 1 × 2); základní text alespoň 24 px; jedna myšlenka na snímek; střídejte výše uvedené vzory stránek.',
    documents:
      'Dokumenty: základní text {body} pt; nadpisy {h4}, {h3}, {h2} a {h1} pt; stejné barvy a rodiny písem.',
    posters:
      'Plakáty: nejprve určete velikost Display ({display} px při šířce 1080 px); vše ostatní je zřetelně menší.',
    never: 'Nikdy',
    tokensOnly:
      'Nikdy nepoužívejte barvy, písma, velikosti, rohy ani stíny, které nejsou mezi výše uvedenými tokeny.',
    failing: 'Nikdy nenastavujte text {fg} na {bg}: {ratio}:1 nesplňuje AA.',
  },
  forUserKind: (name, kind) => `Navrhněte ${KIND_CS[kind]} ve stylu ${name}.`,
  subject:
    'Každé zadání pro obrázek napište podle tohoto vzoru a `{subject}` nahraďte jednou jednoduchou větou, která pojmenuje všechny prvky, jež musí být vidět, například: „Námět: zátiší na desce stolu: kulatá keramická konvice, dva malé šálky a zavřená kniha.“ Obrázky bez textu, log a obličejů.',
  video: {
    intro: 'Vytvořte video ve stylu {name}.',
    motion: 'Pohyb',
    rules: 'Video',
    personalities: {
      calm: 'Klidný: neuspěchaný a měkký; nic nepodskakuje. Křivka pohybu: ease-out.',
      smooth:
        'Plynulý: prvky přiklouznou na místo z odstupu asi 12 px a usadí se bez překmitu. Křivka pohybu: cubic-bezier(0.22, 1, 0.36, 1), silný ease-out.',
      spring:
        'Pružný: prvky rostou z 96 % s mírným překmitem a poté se usadí. Křivka pohybu: pružina.',
      'stop-motion':
        'Poklatková animace: každý pohyb ve 4 viditelných krocích, jako by byl natočen snímek po snímku; každý prvek dosedne s náhodným sklonem až 1°.',
      showcase:
        'Efektní: jeden výrazný pohyb nese veškerou energii; vše ostatní zůstává klidné. Křivka pohybu: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Nadpisy a čísla',
      text: 'Text a tlačítka',
      picture: 'Obrázky',
      other: 'Ikony, grafy a tvary',
    },
    entrance: '{part} nastupují: {effect}, {ms} ms (snímků: {frames})',
    stagger:
      'Odstup {ms} ms (snímků: {frames}), směrem ven od toho, co pohyb vyvolalo; každý prvek začne, když je předchozí z jedné třetiny hotov.',
    exit: 'Odchody {min}–{max} ms, o 40–50 % kratší než nástup a zrychlující, nebo odjíždějící s kamerou; nikdy zeslábnutí po výdrži.',
    emphasis: 'Zdůraznění: {effect}, jednou, na klíčovém čísle nebo výzvě k akci.',
    noEmphasis: 'Zdůraznění velikostí a barvou, ne pohybem.',
    transition:
      'Podpisový přechod z vlastního média stylu (papír se skládá nebo trhá, inkoust se rozpíjí, fotografie se otevírá skrz předmět v ní): {effect}, {ms} ms (snímků: {frames}), u střihu, na kterém záleží nejvíc.',
    effects: {
      fade: 'plynulé objevení',
      'fly-up': 'vyjetí zdola na místo',
      'fly-left': 'zasunutí zleva',
      zoom: 'zvětšení z o něco menší velikosti',
      wipe: 'odkrytí',
      typewriter: 'psaní písmeno po písmenu',
      pulse: 'jeden pulz',
      grow: 'mírné zvětšení a usazení',
      teeter: 'malé zhoupnutí ze strany na stranu',
      spin: 'jedna celá otočka',
    },
    transitions: {
      fade: 'barva pozadí se vyvalí z předmětu na obrazovce a odtáhne se na další záběr',
      dissolve: 'shodný střih na tvar nebo barvu, které mají oba záběry společné',
      push: 'další záběr vytlačí starý ve směru, kterým se věci už pohybují',
      wipe: 'stírání tvarem ze světa obrazu (okraj stránky, tah štětcem, předmět procházející záběrem)',
      zoom: 'kamera projede skrz předmět (okno, písmeno, tečku) do dalšího záběru',
      cover: 'další záběr se přesune přes starý za předmětem, který prochází záběrem',
      uncover: 'starý záběr odjede jako stránka nebo karta a odkryje další',
      split: 'záběr se rozevře podél čáry v obraze',
      morph: 'společné prvky putují na svá nová místa',
      circle: 'clona, která se otevírá od předmětu na obrazovce (slunce, tečky, čočky)',
    },
    frame:
      'Formát obrazu: 16:9 (1920 × 1080) nebo 9:16 (1080 × 1920), 30 fps. Text a obličeje držte v bezpečné oblasti, 5 % od každého okraje; v poměru 9:16 nechte navíc volných horních 15 % a spodních 20 %, kde aplikace umisťují svá tlačítka.',
    shots:
      'Záběry po {min}–{max} s; každý záběr říká, co dělá objekt (slovesem děje: „objeví se“ jím není). Výše uvedená rozvržení střídejte záběr od záběru.',
    subject:
      'Natáčejte objekt, ne stránku: {subject}. Tento objekt v každém záběru něco dělá (putuje, otáčí se, naklání se, dosedá) a vede oko přes střihy; alespoň v polovině záběrů se něco otáčí.',
    subjects: {
      photo: 'jedna skutečná věc z fotografií, vystřižená z pozadí (loď, hrnek, kolo)',
      painting: 'jeden namalovaný předmět (loď, ovoce, pták)',
      drawing: 'jeden předmět nakreslený linkou, který se sám kreslí',
      print: 'jeden tištěný motiv, řezaný jako tisková forma nebo razítko (pták, klíč, slunce)',
      craft:
        'jeden předmět z papíru nebo ruční práce (vystřižený papírový pták, složená loďka, vyšité srdce)',
      digital: 'jeden plochý vektorový objekt nebo piktogram',
      'art-movement': 'jeden předmět nakreslený vlastními tvary daného směru',
      'east-asian': 'jeden předmět malovaný štětcem (ryba, větvička, měsíc)',
      'world-folk': 'jeden lidový motiv (pták, květina, postava)',
      design:
        'jeden geometrický předmět, který se chová jako věc (disk a držadlo: pánev zvednutá, nakloněná a odložená)',
      animation: 'jedna postava nebo rekvizita nakreslená v tomto stylu',
      genre: 'jeden příznačný předmět daného žánru',
      literature: 'jeden předmět ze světa příběhu (kniha, lampa, dopis)',
      profession: 'jeden nástroj nebo výrobek daného řemesla',
      'world-contemporary': 'jeden předmět z ulic a obrazovek dané kultury',
    },
  },
  check: {
    strongest:
      'Nejvýraznější prvky stylu použijte jen pro to, co má přitáhnout pozornost jako první; základní text a drobné detaily ponechte prosté a čitelné.',
    share: 'asi {pct} %',
    ratio: 'Typografická škála: každá následující velikost je {ratio}násobkem předchozí.',
    tiers: {
      display: 'Titulkové písmo',
      heading: 'Nadpisy',
      label: 'Popisky',
      body: 'Základní text',
    },
    cases: {
      upper: 'samá velká písmena',
      lower: 'samá malá písmena',
      title: 'hlavní slova s velkým písmenem',
      sentence: 'velká písmena jako ve větě',
      'small-caps': 'kapitálky',
    },
    tier: '{tier}: {case}, mezery mezi písmeny {tracking} em, výška řádku {leading}',
    title: 'Před dokončením zkontrolujte',
    colours: 'Pouze tyto barvy:',
    shares: 'Pouze tyto barvy, každá přibližně na uvedeném podílu plochy:',
    fonts: 'Pouze tato písma a jejich tloušťky: {fonts}.',
    pairs: 'Základní text pouze v těchto dvojicích barev (4.5:1):',
    large: 'Nadpisy a velký text mohou použít i tyto dvojice s kontrastem alespoň 3:1:',
    pair: '{fg} na {bg} ({ratio}:1)',
    buttons:
      'Popisky tlačítek na pozadí {bg}: žádná barva nedosáhne kontrastu 4.5:1; nejlepší je {fg} s poměrem {ratio}:1, proto použijte velké tučné popisky.',
    avoid: 'Nic z následujícího',
    preview:
      'Pokud můžete zobrazit náhled nebo výsledek vykreslit, prohlédněte si jej a opravte vše, co odporuje tomuto seznamu.',
  },
  never: {
    items: {
      colour: 'Barevné palety',
      fonts: 'Kombinace písem',
      layout: 'Rozvržení',
      motion: 'Pohyb',
      texture: 'Textury',
      ornaments: 'Ozdoby',
      charts: 'Styly grafů',
    },
    hues: 'Hlavní nebo akcentní barva v některém z těchto odstínů: {hues}',
    hue: {
      red: 'červená',
      orange: 'oranžová',
      yellow: 'žlutá',
      green: 'zelená',
      cyan: 'azurová',
      blue: 'modrá',
      purple: 'fialová',
      pink: 'růžová',
    },
    flags: {
      gradient: 'Přechodové výplně',
      shadow: 'Stíny jakéhokoli druhu',
      'soft-shadow': 'Měkké rozostřené stíny (ostré posunuté stíny jsou v pořádku)',
      glow: 'Záře',
    },
    rounded: 'Zaoblené rohy',
    radius: 'Rohy s poloměrem zaoblení větším než {pct} % kratší strany',
  },
}
