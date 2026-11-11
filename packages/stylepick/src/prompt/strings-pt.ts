// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Portuguese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_PT: Record<PageKind, string> = {
  deck: 'apresentação',
  poster: 'cartaz',
  site: 'site',
  doc: 'documento',
  social: 'publicação nas redes sociais',
  card: 'cartão',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`

export const PROMPT_PT: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Identidade visual',
  palette: 'Paleta',
  type: 'Tipografia',
  detail: 'Linhas, formas e imagens',
  composition: 'Composição',
  pictures: 'Imagens',
  avoid: 'Evitar',
  accentOnly: 'Em pequenos apontamentos',
  picture: {
    lead: 'Estilo {name}',
    palette: 'Paleta',
    roles: {
      ground: 'fundo',
      text: 'traços em primeiro plano',
      primary: 'cor principal',
      accent: 'cor de destaque',
      accent2: 'pequenos apontamentos de cor',
    },
    aspect: 'Proporção: 3:2 (ajuste conforme necessário)',
    avoid: 'Evitar',
    exclusions: {
      text: 'texto ou letras',
      logos: 'logótipos',
      watermarks: 'marcas de água',
      brands: 'marcas reais',
      people: 'pessoas reais',
    },
  },
  forKind: (name, kind) => `Crie um modelo de ${KIND_PT[kind]} no estilo ${name}.`,
  forUser: (name) => `Crie um design no estilo ${name}.`,
  forAi: (name) => `Estilo: ${name}. Crie o design neste estilo.`,
  reference:
    'Use estas indicações como referência, não como um regulamento: mantenha o espírito do estilo e adapte os pormenores ao conteúdo.',
  roles: {
    ground: 'fundo da página',
    surface: 'painéis e cartões',
    text: 'texto',
    muted: 'texto secundário',
    primary: 'cor principal: títulos, formas de maior destaque, botões',
    accent: 'segunda cor, em áreas menores',
    accent2: 'terceira cor, nos apontamentos mais pequenos',
    line: 'filetes e contornos',
  },
  lightSet: 'Páginas claras',
  darkSet: 'Páginas escuras',
  voiceLabel: 'Tom dos textos',
  cjk: 'Para texto em chinês, japonês e coreano',
  heading: 'Títulos',
  body: 'Corpo do texto',
  accentFace: 'Citações e destaques',
  lines: 'Linhas',
  shapes: 'Formas e molduras de imagem',
  photos: 'Tratamento das fotografias',
  icons: 'Ícones',
  density: 'Densidade',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filete duplo',
          thickThin: 'filete grosso seguido de fino',
          thinThick: 'filete fino seguido de grosso',
          tri: 'filete triplo',
        }[l.compound],
      l.dash &&
        { dashed: 'tracejado', dotted: 'pontilhado', 'dash-dot': 'traços e pontos alternados' }[
          l.dash
        ],
      `filetes de ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'imagens recortadas nesta forma'
        : s.corners === 0
          ? 'cantos retos'
          : `cantos arredondados com um raio de ${Math.round(s.corners * 100)} % do lado menor`,
      s.shadow && 'sombra suave',
      s.glow && 'brilho',
      s.outlined && 'cartões com contorno',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Layouts a alternar:',
  plan: {
    deck: (l) =>
      `Planeie os diapositivos: use ${l[0]} na capa, ${l[1] ?? l[0]} nas aberturas de secção e alterne entre ${list(l)} nos diapositivos de conteúdo. Nunca repita o mesmo layout em dois diapositivos seguidos; dê a cada um um ponto focal claro.`,
    poster: (l) =>
      `Escolha um layout, ${l[0]}${l[1] ? ` ou ${l[1]}` : ''}, e mantenha essa escolha: um elemento dominante e todos os outros claramente menores.`,
    site: (l) =>
      `Use ${l[0]} na secção de abertura; nas secções seguintes, alterne entre ${list(l.slice(1).length ? l.slice(1) : l)} sobre uma grelha comum.`,
    doc: (l) =>
      `Use ${l[0]} na capa, ${l[1] ?? l[0]} nas páginas interiores e ${l[2] ?? l[0]} nas páginas de destaque.`,
    social: (l) =>
      `Um layout por publicação, ${l[0]}; ao longo de uma série, alterne entre ${list(l)}.`,
    card: (l) =>
      `Use ${l[0]} na frente e ${l[1] ?? l[0]} no verso, com um tratamento mais discreto.`,
  },
  examples: {
    title: 'Exemplos a estudar',
    intro:
      'Se conseguir abrir ligações web, estude primeiro estes exemplos: mostram o estilo em uso. Reproduza a linguagem visual (cor, tipografia, linhas, textura, composição); nunca copie o conteúdo, os textos ou as imagens. Sem acesso à web, ignore-os.',
    page: 'Uma página web em funcionamento neste estilo',
    picture: 'Uma imagem neste estilo',
    preview: 'Um design neste estilo',
    colon: ': ',
  },
  fonts: {
    title: 'Fontes',
    roles: {
      heading: 'Títulos',
      body: 'Corpo do texto',
      accent: 'Citações e destaques',
      'zh-heading': 'Títulos em chinês',
      'zh-body': 'Corpo do texto em chinês',
      'ja-heading': 'Títulos em japonês',
      'ja-body': 'Corpo do texto em japonês',
      'ko-heading': 'Títulos em coreano',
      'ko-body': 'Corpo do texto em coreano',
    },
    gladoffice:
      'Carregue cada fonte a partir do site de fontes do GladOffice: coloque a respetiva linha no <head> da página e depois defina a propriedade font-family em CSS.',
    google:
      'Carregue as fontes a partir do Google Fonts: coloque esta linha no <head> da página e depois defina a propriedade font-family de cada uma em CSS.',
    googleMissing:
      'Estas fontes não estão no Google Fonts; carregue-as a partir do site de fontes do GladOffice, com uma linha por fonte no <head>:',
    download: 'Disponibilize as fontes junto da página. Para cada fonte abaixo:',
    steps: [
      '1. Descarregue todos os seus zips e extraia-os para a pasta dessa fonte junto da página; mantenha aí o documento de licença (todos os zips contêm o mesmo).',
      '2. Coloque as respetivas linhas no <head> da página.',
      '3. Defina a propriedade font-family em CSS.',
    ],
    zip: 'Zip',
    folder: 'Pasta',
    fallback:
      'Se uma fonte não carregar, use a família genérica mais próxima (serif, sans-serif, monospace ou cursive, conforme o caso), nunca outra fonte com nome próprio.',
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
    `Crie ${kind === 'deck' || kind === 'social' ? 'uma' : 'um'} ${KIND_PT[kind]} no estilo ${name}.`,
  subject:
    'Escreva cada instrução para imagem segundo este modelo, substituindo `{subject}` por uma frase simples que nomeie todos os elementos que devem aparecer, por exemplo: «Tema: uma natureza-morta sobre uma mesa: um bule redondo de cerâmica, dois copos pequenos e um livro fechado.» Sem texto, logótipos ou rostos nas imagens.',
}
