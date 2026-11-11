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
    title: '{name} — design system',
    intro:
      'This is the design system of this project. Every screen, page and document in it follows this file: use only these tokens and rules, and never invent new colours, fonts, sizes or effects.',
    colours: 'Colour tokens',
    lightScheme: 'Light scheme',
    darkScheme: 'Dark scheme',
    oneScheme: 'This style has one scheme only: keep these colours in dark mode too.',
    tokens: {
      bg: 'page background',
      surface: 'panels, cards and inputs',
      text: 'body text and headings',
      'text-muted': 'secondary text',
      primary: 'main colour: primary buttons, key shapes, links where they pass',
      secondary: 'second colour, in smaller areas',
      accent: 'third colour, the smallest touches',
      border: 'rules and borders',
      'on-primary': 'text and icons on the main colour',
    },
    css: 'Always use them as CSS custom properties, never as raw values in components:',
    pass: 'Text pairs that pass AA (4.5:1); use text only in these pairs:',
    pair: '{fg} on {bg}: {ratio}:1',
    typography: 'Typography',
    families: 'Use these families for every text:',
    scale: 'Type scale: ratio {ratio} on a 16 px body. Use only these sizes:',
    scaleHead: '| Level | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      h4: 'Heading 4',
      body: 'Body',
      small: 'Small',
      caption: 'Caption',
    },
    weights: 'Weights: headings {heading}, body text {body}, emphasis {bold}.',
    accentWeight: 'Quotes and highlights: weight {accent}.',
    leading:
      'Line heights: headings {heading}, body text {body}, Chinese, Japanese and Korean body text {cjk}.',
    space: 'Space, shape and depth',
    spacing:
      'Spacing scale; the base step is {base} px. Every margin, gap and padding is one of these steps:',
    corners: 'Corners: small {sm}, medium {md}, large {lg}, full {full}.',
    pillCorners:
      'Buttons, inputs and chips are fully round; cards and dialogs use the large corner.',
    border: 'Border: {border}.',
    noBorder: 'Border: none; separate areas with the surface colour and space.',
    shadows: 'Shadows: {one} for raised parts, {two} for dialogs and menus.',
    noShadow: 'Shadows: none; depth comes from colour and borders only.',
    rules: 'Rules: {name} ({detail}).',
    surface: 'Surfaces: flat fills.',
    glass:
      'Surfaces: translucent panels over a blurred background (`backdrop-filter: blur(16px)`), with the border as a highlight.',
    texture: 'Texture: {texture}, over the page background only, never under small text.',
    components: 'Components',
    componentsIntro: 'Build every control from the tokens above. Every control has these states:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Active (pressed): {active}.',
      focus: 'Focus-visible: {focus}; never remove it.',
      disabled: 'Disabled: {disabled}; no hover.',
      selected: 'Selected: {selected}.',
    },
    parts: {
      primary: 'Primary button',
      secondary: 'Secondary button',
      ghost: 'Ghost button',
      input: 'Inputs and selects',
      card: 'Cards',
      nav: 'Navigation bar',
      chip: 'Tags and chips',
      link: 'Links',
      table: 'Tables',
      dialog: 'Dialogs',
      icons: 'Icons',
    },
    layout: 'Layout and responsive',
    patterns: 'Use these page patterns, and vary them from page to page:',
    grid: 'Grid: 12 columns with a {gutter} px gutter; content at most {max} px wide, centred.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Below 640 px: one column; every heading steps down one level; side margins {margin} px.',
      medium: '640 to 1023 px: up to 6 columns; the navigation collapses into a menu button.',
      large: '1024 to 1279 px: 12 columns and the full navigation bar.',
      wide: '1280 px and wider: the content stays at {max} px; only the space around it grows.',
    },
    pictures: 'Pictures',
    photos: 'Photo treatment: {photos}.',
    frames: 'Frames: {name} ({detail}).',
    pattern: 'Picture prompt for an image model; replace {subject} with what the picture shows:',
    materials: 'Other materials',
    slides:
      'Slides: 1920 × 1080 px; titles {title} px (Heading 1 × 2); body text at least 24 px; one idea per slide; vary the page patterns above.',
    documents:
      'Documents: body text {body} pt; headings {h4}, {h3}, {h2} and {h1} pt; the same colours and families.',
    posters:
      'Posters: set the display size first ({display} px at 1080 px wide); everything else clearly smaller.',
    never: 'Never',
    tokensOnly: 'Never use a colour, font, size, corner or shadow that is not a token above.',
    failing: 'Never set {fg} text on {bg}: {ratio}:1 fails AA.',
  },
  forUserKind: (name, kind) => `Navrhněte ${KIND_CS[kind]} ve stylu ${name}.`,
  subject:
    'Každé zadání pro obrázek napište podle tohoto vzoru a `{subject}` nahraďte jednou jednoduchou větou, která pojmenuje všechny prvky, jež musí být vidět, například: „Námět: zátiší na desce stolu: kulatá keramická konvice, dva malé šálky a zavřená kniha.“ Obrázky bez textu, log a obličejů.',
}
