// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in German (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_DE: Record<PageKind, string> = {
  deck: 'Präsentation',
  poster: 'Plakat',
  site: 'Website',
  doc: 'Dokument',
  social: 'Beitrag für soziale Medien',
  card: 'Karte',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} und ${xs.at(-1)}`

export const PROMPT_DE: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Visuelle Gestaltung',
  palette: 'Farbpalette',
  type: 'Typografie',
  detail: 'Linien, Formen und Bilder',
  composition: 'Komposition',
  pictures: 'Bilder',
  avoid: 'Vermeiden',
  accentOnly: 'Sparsam als Akzent',
  picture: {
    lead: 'Stil „{name}“',
    palette: 'Farbpalette',
    roles: {
      ground: 'Hintergrund',
      text: 'Striche im Vordergrund',
      primary: 'Hauptfarbe',
      accent: 'Akzentfarbe',
      accent2: 'kleinste Farbakzente',
    },
    aspect: 'Seitenverhältnis: 3:2 (bei Bedarf anpassen)',
    avoid: 'Vermeiden',
    exclusions: {
      text: 'Text oder Schriftzüge',
      logos: 'Logos',
      watermarks: 'Wasserzeichen',
      brands: 'reale Marken',
      people: 'reale Personen',
    },
  },
  forKind: (name, kind) =>
    `Erstellen Sie eine Vorlage im Stil „${name}“ für das Format „${KIND_DE[kind]}“.`,
  forUser: (name) => `Gestalten Sie den Entwurf im Stil „${name}“.`,
  forAi: (name) => `Stil: ${name}. Setzen Sie den Entwurf in diesem Stil um.`,
  reference:
    'Nutzen Sie diese Angaben als Orientierung: Bewahren Sie den Charakter des Stils und passen Sie die Einzelheiten an den Inhalt an, statt alles als feste Vorschrift zu verstehen.',
  roles: {
    ground: 'Seitenhintergrund',
    surface: 'Flächen und Karten',
    text: 'Text',
    muted: 'nachgeordneter Text',
    primary: 'Hauptfarbe: Überschriften, zentrale Formen, Schaltflächen',
    accent: 'zweite Farbe auf kleineren Flächen',
    accent2: 'dritte Farbe für die kleinsten Akzente',
    line: 'Trennlinien und Umrandungen',
  },
  lightSet: 'Helle Seiten',
  darkSet: 'Dunkle Seiten',
  voiceLabel: 'Tonalität der Texte',
  cjk: 'Für chinesische, japanische und koreanische Texte',
  heading: 'Überschriften',
  body: 'Fließtext',
  accentFace: 'Zitate und Hervorhebungen',
  lines: 'Linien',
  shapes: 'Formen und Bildrahmen',
  photos: 'Fotobearbeitung',
  icons: 'Symbole',
  density: 'Gestaltungsdichte',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'Doppellinie',
          thickThin: 'dicke und dünne Linie',
          thinThick: 'dünne und dicke Linie',
          tri: 'Dreifachlinie',
        }[l.compound],
      l.dash &&
        { dashed: 'gestrichelt', dotted: 'gepunktet', 'dash-dot': 'Strich-Punkt-Muster' }[l.dash],
      `${l.px} px starke Linien`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'Bilder in dieser Form zugeschnitten'
        : s.corners === 0
          ? 'rechtwinklige Ecken'
          : `abgerundete Ecken mit einem Radius von ${Math.round(s.corners * 100)} % der kürzeren Seite`,
      s.shadow && 'weicher Schatten',
      s.glow && 'Leuchteffekt',
      s.outlined && 'Karten mit Umrandung',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Layouts zum Abwechseln:',
  plan: {
    deck: (l) =>
      `Planen Sie die Folien: ${l[0]} für die Titelfolie, ${l[1] ?? l[0]} für Abschnittsanfänge; wechseln Sie auf den Inhaltsfolien zwischen ${list(l)}. Verwenden Sie nie dasselbe Layout auf zwei aufeinanderfolgenden Folien; geben Sie jeder Folie einen klaren Blickfang.`,
    poster: (l) =>
      `Wählen Sie ein Layout, ${l[0]}${l[1] ? ` oder ${l[1]}` : ''}, und bleiben Sie dabei: ein dominantes Element, alles andere deutlich kleiner.`,
    site: (l) =>
      `${l[0]} für den Einstiegsbereich; in den folgenden Abschnitten wechseln sich ${list(l.slice(1).length ? l.slice(1) : l)} auf einem einheitlichen Raster ab.`,
    doc: (l) =>
      `${l[0]} für das Deckblatt; ${l[1] ?? l[0]} für die Innenseiten und ${l[2] ?? l[0]} für besonders hervorgehobene Seiten.`,
    social: (l) =>
      `Ein Layout pro Beitrag, ${l[0]}; wechseln Sie innerhalb einer Serie zwischen ${list(l)}.`,
    card: (l) =>
      `${l[0]} für die Vorderseite; ${l[1] ?? l[0]} für die zurückhaltender gestaltete Rückseite.`,
  },
  examples: {
    title: 'Beispiele zum Studieren',
    intro:
      'Falls Sie Weblinks öffnen können, sehen Sie sich zuerst diese Beispiele an: Sie zeigen den Stil im Einsatz. Orientieren Sie sich an der visuellen Gestaltung (Farben, Typografie, Linien, Textur, Komposition); kopieren Sie niemals Inhalte, Texte oder Bilder. Ohne Webzugriff überspringen Sie die Beispiele.',
    page: 'Eine erreichbare Webseite in diesem Stil',
    picture: 'Ein Bild in diesem Stil',
    preview: 'Ein Entwurf in diesem Stil',
    colon: ': ',
  },
  fonts: {
    title: 'Schriftarten',
    roles: {
      heading: 'Überschriften',
      body: 'Fließtext',
      accent: 'Zitate und Hervorhebungen',
      'zh-heading': 'Chinesische Überschriften',
      'zh-body': 'Chinesischer Fließtext',
      'ja-heading': 'Japanische Überschriften',
      'ja-body': 'Japanischer Fließtext',
      'ko-heading': 'Koreanische Überschriften',
      'ko-body': 'Koreanischer Fließtext',
    },
    gladoffice:
      'Laden Sie jede Schriftart von der GladOffice-Schriftartenseite: Fügen Sie ihre Zeile in den <head> der Seite ein und legen Sie anschließend ihre font-family in CSS fest.',
    google:
      'Laden Sie die Schriftarten von Google Fonts: Fügen Sie diese Zeile in den <head> der Seite ein und legen Sie anschließend für jede Schriftart die font-family in CSS fest.',
    googleMissing:
      'Diese Schriftarten sind nicht bei Google Fonts verfügbar. Laden Sie sie von der GladOffice-Schriftartenseite, jeweils mit einer eigenen Zeile im <head>:',
    download:
      'Stellen Sie die Schriftdateien zusammen mit der Seite bereit. Für jede Schriftart unten:',
    steps: [
      '1. Laden Sie alle zugehörigen ZIP-Archive herunter und entpacken Sie sie in den Ordner dieser Schriftart neben der Seite. Bewahren Sie dort die Lizenzdatei auf (jedes Archiv enthält dieselbe).',
      '2. Fügen Sie die zugehörigen Zeilen in den <head> der Seite ein.',
      '3. Legen Sie die font-family in CSS fest.',
    ],
    zip: 'ZIP-Archiv',
    folder: 'Ordner',
    fallback:
      'Falls eine Schriftart nicht geladen wird, verwenden Sie die am besten passende generische Schriftfamilie (serif, sans-serif, monospace oder cursive), niemals eine andere namentlich festgelegte Schriftart.',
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
    `Gestalten Sie ${kind === 'deck' || kind === 'site' || kind === 'card' ? 'eine' : kind === 'social' ? 'einen' : 'ein'} ${KIND_DE[kind]} im Stil „${name}“.`,
  subject:
    'Schreiben Sie jeden Bildprompt nach diesem Muster und ersetzen Sie `{subject}` durch einen einfachen Satz, der alle erforderlichen Elemente benennt, zum Beispiel: „Motiv: ein Stillleben auf einer Tischplatte: eine runde Teekanne aus Keramik, zwei kleine Tassen und ein geschlossenes Buch.“ Keine Texte, Logos oder Gesichter in den Bildern.',
}
