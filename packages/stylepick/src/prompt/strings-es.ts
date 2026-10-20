// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Spanish (docs/spec/stylepick.md 8.1). */
import type { PromptKind, PromptStrings } from './style-prompt'

const KIND_ES: Record<PromptKind, string> = {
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
  subject:
    'Redacta cada indicación para imágenes siguiendo esta plantilla y sustituye `{subject}` por una frase sencilla que enumere todos los elementos que deben aparecer, por ejemplo: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No incluyas texto, logotipos ni rostros en las imágenes.',
}
