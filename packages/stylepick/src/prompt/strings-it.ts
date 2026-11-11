// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Italian (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_IT: Record<PageKind, string> = {
  deck: 'presentazione',
  poster: 'poster',
  site: 'sito web',
  doc: 'documento',
  social: 'post per i social media',
  card: 'biglietto',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`

export const PROMPT_IT: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Aspetto visivo',
  palette: 'Palette',
  type: 'Tipografia',
  detail: 'Linee, forme e immagini',
  composition: 'Composizione',
  pictures: 'Immagini',
  avoid: 'Da evitare',
  accentOnly: 'Solo a piccoli tocchi',
  picture: {
    lead: 'Stile {name}',
    palette: 'Palette',
    roles: {
      ground: 'sfondo',
      text: 'segni in primo piano',
      primary: 'colore principale',
      accent: 'colore d’accento',
      accent2: 'minimi tocchi di colore',
    },
    aspect: 'Rapporto d’aspetto: 3:2 (modificabile secondo le esigenze)',
    avoid: 'Da evitare',
    exclusions: {
      text: 'testo o lettere',
      logos: 'loghi',
      watermarks: 'filigrane',
      brands: 'marchi reali',
      people: 'persone reali',
    },
  },
  forKind: (name, kind) => `Crea un modello di ${KIND_IT[kind]} nello stile ${name}.`,
  forUser: (name) => `Progetta nello stile ${name}.`,
  forAi: (name) => `Stile: ${name}. Realizza il progetto in questo stile.`,
  reference:
    'Usa queste indicazioni come riferimento, senza prenderle alla lettera: mantienine lo spirito e adatta i dettagli al contenuto.',
  roles: {
    ground: 'sfondo della pagina',
    surface: 'pannelli e schede',
    text: 'testo',
    muted: 'testo secondario',
    primary: 'colore principale: titoli, forme di rilievo, pulsanti',
    accent: 'secondo colore, su aree più piccole',
    accent2: 'terzo colore, per i tocchi più discreti',
    line: 'filetti e bordi',
  },
  lightSet: 'Pagine chiare',
  darkSet: 'Pagine scure',
  voiceLabel: 'Tono dei testi',
  cjk: 'Per i testi in cinese, giapponese e coreano',
  heading: 'Titoli',
  body: 'Corpo del testo',
  accentFace: 'Citazioni ed elementi in evidenza',
  lines: 'Linee',
  shapes: 'Forme e cornici delle immagini',
  photos: 'Trattamento delle foto',
  icons: 'Icone',
  density: 'Densità',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filetto doppio',
          thickThin: 'linea spessa seguita da una sottile',
          thinThick: 'linea sottile seguita da una spessa',
          tri: 'filetto triplo',
        }[l.compound],
      l.dash &&
        { dashed: 'tratteggiato', dotted: 'punteggiato', 'dash-dot': 'tratti e punti alternati' }[
          l.dash
        ],
      `filetti da ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'immagini ritagliate in questa forma'
        : s.corners === 0
          ? 'angoli retti'
          : `angoli arrotondati con raggio pari al ${Math.round(s.corners * 100)} % del lato corto`,
      s.shadow && 'ombra morbida',
      s.glow && 'bagliore',
      s.outlined && 'schede con contorno',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Impaginazioni da alternare:',
  plan: {
    deck: (l) =>
      `Pianifica le diapositive: usa ${l[0]} per la copertina, ${l[1] ?? l[0]} per le aperture di sezione e alterna ${list(l)} per le diapositive di contenuto. Non usare mai la stessa impaginazione per due diapositive consecutive; assegna a ciascuna un punto focale chiaro.`,
    poster: (l) =>
      `Scegli un’impaginazione, ${l[0]}${l[1] ? ` oppure ${l[1]}` : ''}, e mantienila: un elemento dominante e tutti gli altri nettamente più piccoli.`,
    site: (l) =>
      `Usa ${l[0]} per la sezione d’apertura; nelle sezioni successive alterna ${list(l.slice(1).length ? l.slice(1) : l)} su una griglia comune.`,
    doc: (l) =>
      `Usa ${l[0]} per la copertina, ${l[1] ?? l[0]} per le pagine interne e ${l[2] ?? l[0]} per le pagine di approfondimento.`,
    social: (l) => `Una sola impaginazione per post, ${l[0]}; in una serie, alterna ${list(l)}.`,
    card: (l) =>
      `Usa ${l[0]} per il fronte e ${l[1] ?? l[0]} per il retro, con un trattamento più sobrio.`,
  },
  examples: {
    title: 'Esempi da studiare',
    intro:
      'Se puoi aprire collegamenti web, studia prima questi esempi: mostrano lo stile in uso. Riprendine l’aspetto visivo (colore, tipografia, linee, resa delle superfici, composizione); non copiarne mai contenuti, testi o immagini. Se non hai accesso al web, ignorali.',
    page: 'Una pagina web online in questo stile',
    picture: 'Un’immagine in questo stile',
    preview: 'Un progetto grafico in questo stile',
    colon: ': ',
  },
  fonts: {
    title: 'Caratteri tipografici',
    roles: {
      heading: 'Titoli',
      body: 'Corpo del testo',
      accent: 'Citazioni ed elementi in evidenza',
      'zh-heading': 'Titoli in cinese',
      'zh-body': 'Corpo del testo in cinese',
      'ja-heading': 'Titoli in giapponese',
      'ja-body': 'Corpo del testo in giapponese',
      'ko-heading': 'Titoli in coreano',
      'ko-body': 'Corpo del testo in coreano',
    },
    gladoffice:
      'Carica ogni carattere dal sito dei caratteri di GladOffice: inserisci la sua riga nel <head> della pagina, poi imposta la proprietà font-family in CSS.',
    google:
      'Carica i caratteri da Google Fonts: inserisci questa riga nel <head> della pagina, poi imposta la proprietà font-family di ciascuno in CSS.',
    googleMissing:
      'Questi caratteri non sono su Google Fonts: caricali dal sito dei caratteri di GladOffice, ciascuno con la propria riga nel <head>:',
    download: 'Ospita i file dei caratteri insieme alla pagina. Per ogni carattere qui sotto:',
    steps: [
      '1. Scarica tutti i suoi archivi zip ed estraili nella sua cartella accanto alla pagina; conserva il file di licenza nella cartella (ogni archivio contiene lo stesso file di licenza).',
      '2. Inserisci le sue righe nel <head> della pagina.',
      '3. Imposta la sua proprietà font-family in CSS.',
    ],
    zip: 'Archivio zip',
    folder: 'Cartella',
    fallback:
      'Se un carattere non si carica, usa la famiglia generica più vicina (serif, sans-serif, monospace o cursive, secondo il caso), mai un altro carattere indicato per nome.',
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
  forUserKind: (name, kind) =>
    `Progetta ${kind === 'deck' ? 'una' : 'un'} ${KIND_IT[kind]} nello stile ${name}.`,
  subject:
    'Scrivi ogni prompt per immagini secondo questo modello, sostituendo `{subject}` con una frase semplice che nomini tutti gli elementi da mostrare, per esempio: «Soggetto: una natura morta su un tavolo: una teiera rotonda di ceramica, due tazzine e un libro chiuso.» Niente testo, loghi o volti nelle immagini.',
}
