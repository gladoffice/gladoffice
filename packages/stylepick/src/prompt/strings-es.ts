// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Spanish (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ES: Record<PageKind, string> = {
  deck: 'presentación de diapositivas',
  poster: 'póster',
  site: 'sitio web',
  doc: 'documento',
  social: 'publicación para redes sociales',
  card: 'tarjeta',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`

export const PROMPT_ES: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Aspecto visual',
  palette: 'Paleta',
  type: 'Tipografía',
  detail: 'Líneas, formas e imágenes',
  composition: 'Composición',
  pictures: 'Imágenes',
  avoid: 'Evita',
  accentOnly: 'Como toque sutil',
  picture: {
    lead: 'Estilo {name}',
    palette: 'Paleta',
    roles: {
      ground: 'fondo',
      text: 'trazos en primer plano',
      primary: 'color principal',
      accent: 'acento',
      accent2: 'pequeños toques de color',
    },
    aspect: 'Relación de aspecto: 3:2 (se puede cambiar según convenga)',
    avoid: 'Evitar',
    exclusions: {
      text: 'texto o letras',
      logos: 'logotipos',
      watermarks: 'marcas de agua',
      brands: 'marcas reales',
      people: 'personas reales',
    },
  },
  forKind: (name, kind) => `Crea una plantilla de ${KIND_ES[kind]} con el estilo ${name}.`,
  forUser: (name) => `Diseña con el estilo ${name}.`,
  forAi: (name) => `Estilo: ${name}. Realiza el diseño con este estilo.`,
  reference:
    'Toma estas indicaciones como referencia, no como un reglamento: conserva su espíritu y adapta los detalles al contenido.',
  roles: {
    ground: 'fondo de página',
    surface: 'paneles y tarjetas',
    text: 'texto',
    muted: 'texto secundario',
    primary: 'color principal: títulos, formas destacadas y botones',
    accent: 'segundo color, en áreas más pequeñas',
    accent2: 'tercer color, para los toques más pequeños',
    line: 'líneas divisorias y bordes',
  },
  lightSet: 'Páginas claras',
  darkSet: 'Páginas oscuras',
  voiceLabel: 'Tono de los textos',
  cjk: 'Para textos en chino, japonés y coreano',
  heading: 'Títulos',
  body: 'Cuerpo de texto',
  accentFace: 'Citas y destacados',
  lines: 'Líneas',
  shapes: 'Formas y marcos de imagen',
  photos: 'Tratamiento fotográfico',
  icons: 'Iconos',
  density: 'Densidad',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'línea doble',
          thickThin: 'línea gruesa y fina',
          thinThick: 'línea fina y gruesa',
          tri: 'línea triple',
        }[l.compound],
      l.dash && { dashed: 'a trazos', dotted: 'de puntos', 'dash-dot': 'de trazo y punto' }[l.dash],
      `líneas divisorias de ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'imágenes recortadas con esta forma'
        : s.corners === 0
          ? 'esquinas rectas'
          : `esquinas con un radio del ${Math.round(s.corners * 100)} % del lado corto`,
      s.shadow && 'sombra suave',
      s.glow && 'resplandor',
      s.outlined && 'tarjetas con contorno',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Composiciones para alternar:',
  plan: {
    deck: (l) =>
      `Planifica las diapositivas: usa ${l[0]} para la portada, ${l[1] ?? l[0]} para las aperturas de sección y alterna ${list(l)} en las diapositivas de contenido. Nunca repitas la misma composición en dos diapositivas consecutivas; da a cada una un punto focal claro.`,
    poster: (l) =>
      `Elige una composición, ${l[0]}${l[1] ? ` o ${l[1]}` : ''}, y mantenla: un elemento dominante y todos los demás claramente más pequeños.`,
    site: (l) =>
      `${l[0]} para la sección de apertura; en las secciones siguientes, alterna ${list(l.slice(1).length ? l.slice(1) : l)} sobre una misma retícula.`,
    doc: (l) =>
      `${l[0]} para la portada; ${l[1] ?? l[0]} para las páginas interiores y ${l[2] ?? l[0]} para las páginas especiales.`,
    social: (l) =>
      `Una sola composición por publicación, ${l[0]}; a lo largo de una serie, alterna ${list(l)}.`,
    card: (l) =>
      `${l[0]} para el anverso; ${l[1] ?? l[0]} para el reverso, con un tratamiento más discreto.`,
  },
  examples: {
    colon: ': ',
    title: 'Ejemplos para estudiar',
    intro:
      'Si puedes abrir enlaces web, estudia primero estos ejemplos: muestran este estilo en uso. Reproduce su aspecto visual (color, tipografía, líneas, textura y composición); nunca copies su contenido, textos ni imágenes. Si no tienes acceso a la web, omítelos.',
    page: 'Una página web publicada con este estilo',
    picture: 'Una imagen con este estilo',
    preview: 'Un diseño con este estilo',
  },
  fonts: {
    colon: ': ',
    title: 'Fuentes',
    roles: {
      heading: 'Títulos',
      body: 'Cuerpo de texto',
      accent: 'Citas y destacados',
      'zh-heading': 'Títulos en chino',
      'zh-body': 'Cuerpo de texto en chino',
      'ja-heading': 'Títulos en japonés',
      'ja-body': 'Cuerpo de texto en japonés',
      'ko-heading': 'Títulos en coreano',
      'ko-body': 'Cuerpo de texto en coreano',
    },
    gladoffice:
      'Carga cada fuente desde el sitio de fuentes de GladOffice: añade su línea al <head> de la página y luego define su font-family en CSS.',
    google:
      'Carga las fuentes desde Google Fonts: añade esta línea al <head> de la página y luego define cada font-family en CSS.',
    googleMissing:
      'Estas fuentes no están en Google Fonts, así que cárgalas desde el sitio de fuentes de GladOffice, cada una con su propia línea en el <head>:',
    download: 'Sirve los archivos de fuentes junto con la página. Para cada fuente de la lista:',
    steps: [
      '1. Descarga cada uno de sus zips y descomprímelos todos en su carpeta junto a la página; conserva dentro el archivo de licencia (todos los zips incluyen el mismo archivo de licencia).',
      '2. Añade sus líneas al <head> de la página.',
      '3. Define su font-family en CSS.',
    ],
    zip: 'Zip',
    folder: 'Carpeta',
    fallback:
      'Si una fuente no carga, usa la familia genérica más cercana (serif, sans-serif, monospace o cursive, según corresponda), nunca otra fuente con nombre propio.',
  },
  forUserKind: (name, kind) =>
    `Diseña ${kind === 'deck' || kind === 'social' || kind === 'card' ? 'una' : 'un'} ${KIND_ES[kind]} con el estilo ${name}.`,
  subject:
    'Redacta cada indicación para imágenes siguiendo esta plantilla y sustituye `{subject}` por una frase sencilla que enumere todos los elementos que deben aparecer, por ejemplo: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No incluyas texto, logotipos ni rostros en las imágenes.',
}
