// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Dutch (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_NL: Record<PageKind, string> = {
  deck: 'presentatie',
  poster: 'poster',
  site: 'website',
  doc: 'document',
  social: 'bericht op sociale media',
  card: 'kaart',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} en ${xs.at(-1)}`

export const PROMPT_NL: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Visuele uitstraling',
  palette: 'Kleurenpalet',
  type: 'Typografie',
  detail: 'Lijnen, vormen en afbeeldingen',
  composition: 'Compositie',
  pictures: 'Afbeeldingen',
  avoid: 'Vermijd',
  accentOnly: 'Als subtiel accent',
  picture: {
    lead: 'In de stijl {name}',
    palette: 'Kleurenpalet',
    roles: {
      ground: 'achtergrond',
      text: 'voorgrondelementen',
      primary: 'hoofdkleur',
      accent: 'accent',
      accent2: 'kleinste kleuraccenten',
    },
    aspect: 'Beeldverhouding: 3:2 (pas naar behoefte aan)',
    avoid: 'Vermijd',
    exclusions: {
      text: 'tekst of letters',
      logos: 'logo’s',
      watermarks: 'watermerken',
      brands: 'bestaande merken',
      people: 'echte personen',
    },
  },
  forKind: (name, kind) => `Maak een sjabloon voor een ${KIND_NL[kind]} in de stijl ${name}.`,
  forUser: (name) => `Ontwerp in de stijl ${name}.`,
  forAi: (name) => `Stijl: ${name}. Maak het ontwerp in deze stijl.`,
  reference:
    'Gebruik dit als referentie, niet als regelboek: behoud de geest van de stijl en stem de details af op de inhoud.',
  roles: {
    ground: 'pagina-achtergrond',
    surface: 'panelen en kaarten',
    text: 'tekst',
    muted: 'secundaire tekst',
    primary: 'hoofdkleur: koppen, belangrijke vormen, knoppen',
    accent: 'tweede kleur, op kleinere vlakken',
    accent2: 'derde kleur, voor de kleinste accenten',
    line: 'scheidingslijnen en randen',
  },
  lightSet: 'Lichte pagina’s',
  darkSet: 'Donkere pagina’s',
  voiceLabel: 'Toon van de tekst',
  cjk: 'Voor Chinese, Japanse en Koreaanse tekst',
  heading: 'Koppen',
  body: 'Lopende tekst',
  accentFace: 'Citaten en nadruk',
  lines: 'Lijnen',
  shapes: 'Vormen en afbeeldingskaders',
  photos: 'Fotobewerking',
  icons: 'Pictogrammen',
  density: 'Visuele dichtheid',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'dubbel',
          thickThin: 'dik en dun',
          thinThick: 'dun en dik',
          tri: 'driedubbel',
        }[l.compound],
      l.dash && { dashed: 'gestreept', dotted: 'gestippeld', 'dash-dot': 'streep-punt' }[l.dash],
      `lijnen van ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'afbeeldingen uitgesneden in deze vorm'
        : s.corners === 0
          ? 'rechte hoeken'
          : `afgeronde hoeken met een straal van ${Math.round(s.corners * 100)} % van de korte zijde`,
      s.shadow && 'zachte schaduw',
      s.glow && 'gloed',
      s.outlined && 'kaarten met een omlijning',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Lay-outs om af te wisselen:',
  plan: {
    deck: (l) =>
      `Plan de dia’s: gebruik ${l[0]} voor de omslag, ${l[1] ?? l[0]} voor sectieovergangen en wissel ${list(l)} af voor de inhoudsdia’s. Gebruik nooit dezelfde lay-out op twee opeenvolgende dia’s; geef elke dia één duidelijk aandachtspunt.`,
    poster: (l) =>
      `Kies één lay-out, ${l[0]}${l[1] ? ` of ${l[1]}` : ''}, en houd daaraan vast: één dominant element, alle andere duidelijk kleiner.`,
    site: (l) =>
      `Gebruik ${l[0]} voor de openingssectie; wissel in de secties eronder ${list(l.slice(1).length ? l.slice(1) : l)} af op één samenhangend raster.`,
    doc: (l) =>
      `Gebruik ${l[0]} voor de omslag, ${l[1] ?? l[0]} voor de binnenpagina’s en ${l[2] ?? l[0]} voor uitgelichte pagina’s.`,
    social: (l) => `Eén lay-out per bericht, ${l[0]}; wissel binnen een reeks ${list(l)} af.`,
    card: (l) =>
      `Gebruik ${l[0]} voor de voorkant; houd de achterkant rustiger met ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Voorbeelden om te bestuderen',
    intro:
      'Als je weblinks kunt openen, bestudeer dan eerst deze voorbeelden: ze laten zien hoe deze stijl wordt toegepast. Neem de visuele uitstraling over (kleur, typografie, lijnen, textuur, compositie); kopieer nooit de inhoud, teksten of afbeeldingen. Sla ze over als je geen webtoegang hebt.',
    page: 'Een bestaande webpagina in deze stijl',
    picture: 'Een afbeelding in deze stijl',
    preview: 'Een ontwerp in deze stijl',
    colon: ': ',
  },
  fonts: {
    title: 'Lettertypen',
    roles: {
      heading: 'Koppen',
      body: 'Lopende tekst',
      accent: 'Citaten en nadruk',
      'zh-heading': 'Chinese koppen',
      'zh-body': 'Chinese lopende tekst',
      'ja-heading': 'Japanse koppen',
      'ja-body': 'Japanse lopende tekst',
      'ko-heading': 'Koreaanse koppen',
      'ko-body': 'Koreaanse lopende tekst',
    },
    gladoffice:
      'Laad elk lettertype vanaf de lettertypensite van GladOffice: zet de bijbehorende regel in de <head> van de pagina en stel daarna font-family in via CSS.',
    google:
      'Laad de lettertypen via Google Fonts: zet deze regel in de <head> van de pagina en stel daarna voor elk lettertype font-family in via CSS.',
    googleMissing:
      'Deze lettertypen staan niet op Google Fonts. Laad ze daarom vanaf de lettertypensite van GladOffice, elk met een eigen regel in de <head>:',
    download: 'Serveer de lettertypebestanden samen met de pagina. Voor elk lettertype hieronder:',
    steps: [
      '1. Download alle zipbestanden van het lettertype en pak ze allemaal uit in de bijbehorende map naast de pagina; bewaar het licentiebestand in die map (elk zipbestand bevat hetzelfde licentiebestand).',
      '2. Zet de bijbehorende regels in de <head> van de pagina.',
      '3. Stel font-family in via CSS.',
    ],
    zip: 'Zipbestand',
    folder: 'Map',
    fallback:
      'Als een lettertype niet laadt, val dan terug op de meest passende generieke familie (serif, sans-serif, monospace of cursive), nooit op een ander lettertype met een eigen naam.',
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
  forUserKind: (name, kind) => `Ontwerp een ${KIND_NL[kind]} in de stijl ${name}.`,
  subject:
    'Schrijf elke afbeeldingsprompt volgens dit sjabloon en vervang `{subject}` door één eenvoudige zin die alle elementen noemt die in beeld moeten komen, bijvoorbeeld: “Onderwerp: een stilleven op een tafelblad: een ronde keramische theepot, twee kleine kopjes en een gesloten boek.” Geen tekst, logo’s of gezichten in afbeeldingen.',
}
