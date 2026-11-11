// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Polish (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_PL: Record<PageKind, string> = {
  deck: 'prezentacji',
  poster: 'plakatu',
  site: 'strony internetowej',
  doc: 'dokumentu',
  social: 'posta w mediach społecznościowych',
  card: 'kartki',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} i ${xs.at(-1)}`

export const PROMPT_PL: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Charakter wizualny',
  palette: 'Paleta',
  type: 'Typografia',
  detail: 'Linie, kształty i obrazy',
  composition: 'Kompozycja',
  pictures: 'Obrazy',
  avoid: 'Unikaj',
  accentOnly: 'Jako subtelny akcent',
  picture: {
    lead: 'Styl {name}',
    palette: 'Paleta',
    roles: {
      ground: 'tło',
      text: 'elementy pierwszego planu',
      primary: 'kolor główny',
      accent: 'akcent',
      accent2: 'najdrobniejsze akcenty kolorystyczne',
    },
    aspect: 'Proporcje obrazu: 3:2 (zmień w razie potrzeby)',
    avoid: 'Unikaj',
    exclusions: {
      text: 'tekstu i liter',
      logos: 'logo',
      watermarks: 'znaków wodnych',
      brands: 'rzeczywistych marek',
      people: 'prawdziwych osób',
    },
  },
  forKind: (name, kind) => `Przygotuj szablon ${KIND_PL[kind]} w stylu ${name}.`,
  forUser: (name) => `Przygotuj projekt w stylu ${name}.`,
  forAi: (name) => `Styl: ${name}. Przygotuj projekt w tym stylu.`,
  reference:
    'Traktuj te wskazówki jako punkt odniesienia, a nie zbiór sztywnych reguł: zachowaj charakter stylu, a szczegóły dostosuj do treści.',
  roles: {
    ground: 'tło strony',
    surface: 'panele i karty',
    text: 'tekst',
    muted: 'tekst drugorzędny',
    primary: 'kolor główny: nagłówki, kluczowe kształty, przyciski',
    accent: 'drugi kolor, na mniejszych powierzchniach',
    accent2: 'trzeci kolor, najdrobniejsze akcenty',
    line: 'linie podziału i obramowania',
  },
  lightSet: 'Jasne strony',
  darkSet: 'Ciemne strony',
  voiceLabel: 'Ton tekstów',
  cjk: 'Dla tekstu po chińsku, japońsku i koreańsku',
  heading: 'Nagłówki',
  body: 'Tekst główny',
  accentFace: 'Cytaty i wyróżnienia',
  lines: 'Linie',
  shapes: 'Kształty i ramki obrazów',
  photos: 'Sposób opracowania zdjęć',
  icons: 'Ikony',
  density: 'Zagęszczenie elementów',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'podwójne',
          thickThin: 'gruba i cienka',
          thinThick: 'cienka i gruba',
          tri: 'potrójne',
        }[l.compound],
      l.dash &&
        { dashed: 'kreskowane', dotted: 'kropkowane', 'dash-dot': 'kreskowo-kropkowe' }[l.dash],
      `linie podziału o grubości ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'obrazy przycięte do tego kształtu'
        : s.corners === 0
          ? 'narożniki proste'
          : `narożniki zaokrąglone promieniem ${Math.round(s.corners * 100)} % krótszego boku`,
      s.shadow && 'miękki cień',
      s.glow && 'poświata',
      s.outlined && 'karty z obramowaniem',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Układy do stosowania naprzemiennie:',
  plan: {
    deck: (l) =>
      `Zaplanuj slajdy: okładka w układzie „${l[0]}”, slajdy działowe w układzie „${l[1] ?? l[0]}”, a slajdy z treścią z naprzemiennym wykorzystaniem układów: ${list(l)}. Nigdy nie stosuj tego samego układu na dwóch kolejnych slajdach; na każdym wyznacz jeden wyraźny punkt skupiający uwagę.`,
    poster: (l) =>
      `Wybierz jeden układ, „${l[0]}”${l[1] ? ` lub „${l[1]}”` : ''}, i konsekwentnie go stosuj: jeden element dominujący, wszystkie pozostałe wyraźnie mniejsze.`,
    site: (l) =>
      `Główna sekcja otwierająca w układzie „${l[0]}”; w kolejnych sekcjach stosuj naprzemiennie układy: ${list(l.slice(1).length ? l.slice(1) : l)}, na jednej spójnej siatce.`,
    doc: (l) =>
      `Okładka w układzie „${l[0]}”; strony wewnętrzne w układzie „${l[1] ?? l[0]}”, a strony z wyróżnioną treścią w układzie „${l[2] ?? l[0]}”.`,
    social: (l) =>
      `Jeden układ na post: „${l[0]}”; w obrębie serii stosuj naprzemiennie układy: ${list(l)}.`,
    card: (l) => `Przód w układzie „${l[0]}”; tył spokojniejszy, w układzie „${l[1] ?? l[0]}”.`,
  },
  examples: {
    title: 'Przykłady do przeanalizowania',
    intro:
      'Jeśli możesz otwierać linki internetowe, najpierw przeanalizuj te przykłady: pokazują ten styl w praktyce. Odtwórz charakter wizualny (kolory, typografię, linie, fakturę, kompozycję); nigdy nie kopiuj treści, tekstów ani obrazów. Bez dostępu do internetu pomiń ten krok.',
    page: 'Działająca strona internetowa w tym stylu',
    picture: 'Obraz w tym stylu',
    preview: 'Projekt w tym stylu',
    colon: ': ',
  },
  fonts: {
    title: 'Kroje pisma',
    roles: {
      heading: 'Nagłówki',
      body: 'Tekst główny',
      accent: 'Cytaty i wyróżnienia',
      'zh-heading': 'Nagłówki po chińsku',
      'zh-body': 'Tekst główny po chińsku',
      'ja-heading': 'Nagłówki po japońsku',
      'ja-body': 'Tekst główny po japońsku',
      'ko-heading': 'Nagłówki po koreańsku',
      'ko-body': 'Tekst główny po koreańsku',
    },
    gladoffice:
      'Wczytaj każdy krój pisma z serwisu z fontami GladOffice: umieść odpowiadający mu wiersz w <head> strony, a następnie ustaw jego font-family w CSS.',
    google:
      'Wczytaj kroje pisma z Google Fonts: umieść ten wiersz w <head> strony, a następnie ustaw font-family każdego kroju w CSS.',
    googleMissing:
      'Tych krojów nie ma w Google Fonts, więc wczytaj je z serwisu z fontami GladOffice, każdy za pomocą osobnego wiersza w <head>:',
    download: 'Udostępnij pliki fontów razem ze stroną. Dla każdego z poniższych krojów:',
    steps: [
      '1. Pobierz wszystkie jego archiwa zip i rozpakuj je do przeznaczonego dla niego folderu obok strony; zachowaj w nim plik licencji (każde archiwum zawiera ten sam plik).',
      '2. Umieść odpowiadające mu wiersze w <head> strony.',
      '3. Ustaw jego font-family w CSS.',
    ],
    zip: 'Archiwum zip',
    folder: 'Folder',
    fallback:
      'Jeśli krój pisma się nie wczyta, użyj najbliższej rodziny ogólnej (serif, sans-serif, monospace lub cursive, zależnie od charakteru pisma), nigdy innego kroju wskazanego z nazwy.',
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
  forUserKind: (name, kind) => `Przygotuj projekt ${KIND_PL[kind]} w stylu ${name}.`,
  subject:
    'Napisz każde polecenie wygenerowania obrazu według tego wzorca, zastępując `{subject}` jednym prostym zdaniem, które wymienia wszystkie elementy mające się pojawić, na przykład: „Temat: martwa natura na blacie stołu: okrągły ceramiczny czajniczek, dwie małe filiżanki i zamknięta książka”. Bez tekstu, logo i twarzy na obrazach.',
}
