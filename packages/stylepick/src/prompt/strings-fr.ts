// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in French (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_FR: Record<PageKind, string> = {
  deck: 'présentation',
  poster: 'affiche',
  site: 'site web',
  doc: 'document',
  social: 'publication sur les réseaux sociaux',
  card: 'carte',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs.at(-1)}`

export const PROMPT_FR: PromptStrings = {
  punct: { colon: '\u202f: ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Parti pris visuel',
  palette: 'Palette',
  type: 'Typographie',
  detail: 'Lignes, formes et images',
  composition: 'Composition',
  pictures: 'Images',
  avoid: 'À éviter',
  accentOnly: 'Par petites touches',
  picture: {
    lead: 'Style {name}',
    palette: 'Palette',
    roles: {
      ground: 'fond',
      text: 'traits au premier plan',
      primary: 'couleur principale',
      accent: 'accent',
      accent2: 'petites touches de couleur',
    },
    aspect: 'Format\u202f: 3:2 (modifiable selon les besoins)',
    avoid: 'À éviter',
    exclusions: {
      text: 'texte ou lettres',
      logos: 'logos',
      watermarks: 'filigranes',
      brands: 'marques réelles',
      people: 'personnes réelles',
    },
  },
  forKind: (name, kind) =>
    `Créez un modèle ${kind === 'poster' ? 'd’' : 'de '}${KIND_FR[kind]} dans le style ${name}.`,
  forUser: (name) => `Concevez le visuel dans le style ${name}.`,
  forAi: (name) => `Style\u00a0: ${name}. Réalisez le design dans ce style.`,
  reference:
    'Prenez ces indications comme une référence, pas comme un règlement : gardez-en l’esprit et adaptez les détails au contenu.',
  roles: {
    ground: 'fond de page',
    surface: 'panneaux et cartes',
    text: 'texte',
    muted: 'texte secondaire',
    primary: 'couleur principale : titres, formes majeures et boutons',
    accent: 'deuxième couleur, sur de plus petites surfaces',
    accent2: 'troisième couleur, par touches infimes',
    line: 'filets et bordures',
  },
  lightSet: 'Pages claires',
  darkSet: 'Pages sombres',
  voiceLabel: 'Ton des textes',
  cjk: 'Pour les textes en chinois, japonais et coréen',
  heading: 'Titres',
  body: 'Texte courant',
  accentFace: 'Citations et mises en valeur',
  lines: 'Lignes',
  shapes: 'Formes et cadres d’image',
  photos: 'Traitement des photos',
  icons: 'Icônes',
  density: 'Densité',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filet double',
          thickThin: 'filet épais puis fin',
          thinThick: 'filet fin puis épais',
          tri: 'filet triple',
        }[l.compound],
      l.dash &&
        { dashed: 'en tirets', dotted: 'en pointillés', 'dash-dot': 'tirets et points alternés' }[
          l.dash
        ],
      `filets de ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'images découpées selon cette forme'
        : s.corners === 0
          ? 'angles droits'
          : `coins arrondis avec un rayon de ${Math.round(s.corners * 100)}\u00a0% du petit côté`,
      s.shadow && 'ombre douce',
      s.glow && 'lueur',
      s.outlined && 'cartes avec contour',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Mises en page à alterner :',
  plan: {
    deck: (l) =>
      `Organisez les diapositives\u00a0: utilisez ${l[0]} pour la couverture, ${l[1] ?? l[0]} pour les ouvertures de section, puis alternez ${list(l)} pour les diapositives de contenu. Ne reprenez jamais la même mise en page sur deux diapositives consécutives\u00a0; donnez à chacune un point focal clair.`,
    poster: (l) =>
      `Choisissez une mise en page, ${l[0]}${l[1] ? ` ou ${l[1]}` : ''}, et tenez-vous à ce choix\u00a0: un élément dominant, tous les autres nettement plus petits.`,
    site: (l) =>
      `${l[0]} pour la section d’ouverture\u00a0; dans les sections suivantes, alternez ${list(l.slice(1).length ? l.slice(1) : l)} sur une grille commune.`,
    doc: (l) =>
      `${l[0]} pour la couverture\u00a0; ${l[1] ?? l[0]} pour les pages intérieures et ${l[2] ?? l[0]} pour les pages spéciales.`,
    social: (l) =>
      `Une seule mise en page par publication, ${l[0]}\u00a0; sur une série, alternez ${list(l)}.`,
    card: (l) =>
      `${l[0]} pour le recto\u00a0; ${l[1] ?? l[0]} pour le verso, avec un traitement plus sobre.`,
  },
  examples: {
    colon: '\u202f: ',
    title: 'Exemples à étudier',
    intro:
      'Si vous pouvez ouvrir des liens web, étudiez d’abord ces exemples : ils montrent ce style en situation. Reprenez leur traitement visuel (couleurs, typographie, lignes, texture, composition) ; ne copiez jamais leur contenu, leurs textes ou leurs images. Sans accès au web, ignorez-les.',
    page: 'Une page web en ligne dans ce style',
    picture: 'Une image dans ce style',
    preview: 'Un visuel dans ce style',
  },
  fonts: {
    colon: '\u202f: ',
    title: 'Polices',
    roles: {
      heading: 'Titres',
      body: 'Texte courant',
      accent: 'Citations et mises en valeur',
      'zh-heading': 'Titres en chinois',
      'zh-body': 'Texte courant en chinois',
      'ja-heading': 'Titres en japonais',
      'ja-body': 'Texte courant en japonais',
      'ko-heading': 'Titres en coréen',
      'ko-body': 'Texte courant en coréen',
    },
    gladoffice:
      'Chargez chaque police depuis le site de polices de GladOffice : placez sa ligne dans le <head> de la page, puis définissez sa propriété font-family en CSS.',
    google:
      'Chargez les polices depuis Google Fonts : placez cette ligne dans le <head> de la page, puis définissez la propriété font-family de chacune en CSS.',
    googleMissing:
      'Ces polices ne sont pas sur Google Fonts : chargez-les depuis le site de polices de GladOffice, avec une ligne par police dans le <head> :',
    download: 'Hébergez les fichiers de polices avec la page. Pour chaque police ci-dessous :',
    steps: [
      '1. Téléchargez chacun de ses zips et décompressez-les tous dans son dossier à côté de la page ; conservez-y le fichier de licence (chaque zip contient le même fichier de licence).',
      '2. Placez ses lignes dans le <head> de la page.',
      '3. Définissez sa propriété font-family en CSS.',
    ],
    zip: 'Zip',
    folder: 'Dossier',
    fallback:
      'Si une police ne se charge pas, utilisez la famille générique la plus proche (serif, sans-serif, monospace ou cursive, selon le cas), jamais une autre police désignée par son nom.',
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
    `Concevez ${kind === 'site' || kind === 'doc' ? 'un' : 'une'} ${KIND_FR[kind]} dans le style ${name}.`,
  subject:
    'Rédigez chaque consigne d’image selon ce modèle, en remplaçant `{subject}` par une phrase simple qui nomme tous les éléments devant apparaître, par exemple : "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." Les images ne doivent contenir ni texte, ni logos, ni visages.',
}
