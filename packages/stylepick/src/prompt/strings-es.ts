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
  guide: {
    process: 'Cómo trabajar',
    processLines: [
      '1. Antes de componer, anota qué es esta pieza, quién la usa y dónde, qué debe captar en tres segundos y qué recurso distintivo de este estilo recordará la gente.',
      '2. Imagina la versión que haría cualquiera y crea una distinta: deja que el estilo dé forma a la composición, no te limites a cambiar los colores de una composición estándar.',
      '3. Usa contenido real y concreto (nombres, lugares, fechas, precios). Nada de lorem ipsum, Acme ni Jane Doe, ni de testimonios, premios o estadísticas inventados. Omite los datos que no te hayan dado en vez de inventarlos; no dejes huecos ni notas de "por confirmar".',
      '4. Revisa una vez antes de responder. Con el diseño desenfocado, ¿sigue viéndose primero el elemento principal? ¿Serviría para otro tema sin cambiar nada? ¿Cumple cada elemento una función? ¿Se ha diluido el estilo? Corrígelo todo de una pasada y termina.',
    ],
    craft: 'Ejecución',
    craftLines: [
      '- Tipografía: usa solo las fuentes indicadas arriba; cada nivel debe tener al menos 1.3 veces el tamaño del siguiente; titulares de tres líneas como máximo; interlineado del cuerpo de texto de 1.4 a 1.6 (de 1.6 a 1.8 para chino, japonés y coreano), de 45 a 75 caracteres por línea; destaca con el peso o el tamaño, nunca cambiando el color de una sola palabra.',
      '- Espacio: una sola escala (4, 8, 16, 24, 32, 48, 64, 96 px); espacio ajustado dentro de cada grupo, generoso entre grupos, más por encima de los títulos que por debajo; unos pocos ejes de alineación compartidos.',
      '- Color: las funciones de la paleta indicadas arriba. Contraste del cuerpo de texto de al menos 4.5:1 con lo que realmente tenga detrás, y de 3:1 para texto grande; texto sobre imágenes solo en una zona despejada o sobre una capa semitransparente.',
      '- Textos: breves y concretos, un titular que solo sirva para este tema, botones que digan qué hacen. Sin palabras de relleno (elevate, seamless, unleash, next-gen) ni eslóganes del tipo "Not X. Y.".',
      '- Imágenes: con la técnica propia del estilo y un mismo lenguaje visual; pocas, grandes y cada una con una función; los objetos aislados, recortados y sin fondo; no recortes nada importante. Sin texto, logotipos, marcas reales ni personas reales, ni elementos construidos con formas básicas. Si no puedes crear imágenes, redacta una indicación para cada una a partir del patrón anterior y deja un marco con una etiqueta.',
      '- Prescinde de los recursos que suelen delatar a la AI, salvo que el estilo los pida: una etiqueta en mayúsculas encima de cada título, "01 —" o "02 / 06" decorativos, franjas "A · B · C", flechas añadidas a los botones, tres tarjetas idénticas con iconos en una fila, tarjetas dentro de tarjetas, degradados de morado a azul, resplandores e iconos de emoji.',
      '- Variedad: cambia la composición entre páginas y secciones, nunca repitas la misma dos veces seguidas; no recurras por defecto a una sección de apertura centrada, una retícula de tarjetas o una división en dos mitades iguales.',
      '- Si puedes adjuntar imágenes, añade dos o tres imágenes de ejemplo de este estilo como referencia de la técnica, el color y la textura, no de sus temas.',
    ],
    kind: {
      site: {
        title: 'Para un sitio web',
        lines: [
          '- Una página adaptable y funcional en HTML y CSS: desde 320 px de ancho hasta pantallas grandes, sin desplazamiento horizontal, con una columna en móviles; cuerpo de texto de 16 a 18 px, nada por debajo de 14 px; títulos de sección de al menos 32 px en escritorio.',
          '- La primera pantalla explica qué es y ofrece una acción principal. No sigas por inercia la secuencia de sección de apertura, tres características, testimonios y llamada a la acción: cada sección debe tener su composición y su razón de ser.',
          '- Todo lo que lleve a una dirección es un enlace <a href>, incluso si tiene aspecto de botón; los enlaces a otros sitios se abren en una pestaña nueva (rel="noopener noreferrer"). Cada enlace y botón tiene estados visibles al pasar el cursor y al recibir el foco que no lo mueven ni ocultan su texto, cursor de mano y un área de interacción de 44 px.',
          '- Si hay paletas clara y oscura, sigue prefers-color-scheme y comprueba el contraste en ambas.',
          '- Movimiento: breve (de 150 a 500 ms, transform y opacity), animaciones de entrada una sola vez, nada que se mueva sin fin; respeta prefers-reduced-motion; contenido visible sin JavaScript.',
          '- Líneas divisorias, puntos, bloques y marcos en CSS, no en SVG ni en imágenes; iconos de un solo conjunto, con un mismo grosor de trazo; HTML semántico, texto alternativo y etiquetas encima de los campos de entrada.',
          '- Comprueba el resultado a 320, 390, 768 y 1280 px.',
        ],
      },
      deck: {
        title: 'Para una presentación de diapositivas',
        lines: [
          '- Diapositivas en 16:9 (1920 × 1080). Primero el esquema: para cada diapositiva, su función, título, idea en una frase y elemento visual principal. Una idea por diapositiva.',
          '- Los títulos expresan la idea ("Las reservas han aumentado un 28 % desde mayo", no "Reservas"), en una o dos líneas.',
          '- Con 1920 px de ancho: títulos de 56 a 96 px, cuerpo de texto de al menos 28 px, nada por debajo de 20 px, unas 40 palabras como máximo por diapositiva. Divide una diapositiva sobrecargada en vez de reducir el tamaño del texto.',
          '- Una misma retícula y un mismo sistema de márgenes en todas las diapositivas; los títulos y los elementos recurrentes se mantienen en el mismo sitio.',
          '- Al menos cuatro familias de composiciones en ocho diapositivas, nunca la misma composición dos veces seguidas; una diapositiva despejada después de una densa.',
          '- Con tres o más valores numéricos, usa un gráfico con etiquetas directas y el valor clave destacado; convierte los pasos en un diagrama de flujo; una cifra a gran tamaño puede ocupar toda una diapositiva.',
          '- Cada diapositiva lleva notas para el presentador: de dos a cuatro frases sobre lo que debe decir.',
          '- Termina con un cierre real: una acción, un contacto o una fecha.',
        ],
      },
      poster: {
        title: 'Para un póster o folleto',
        lines: [
          '- Entrega una mesa de trabajo de tamaño fijo (por ejemplo, A3 vertical o 1080 × 1350 px), no una página con desplazamiento.',
          '- Un elemento dominante, la imagen o el titular, y tres niveles claros: titular, datos clave y letra pequeña. Se entiende en medio segundo a 300 px de ancho y desde unos metros de distancia.',
          '- Un titular de pocas palabras; fecha, lugar y cómo participar agrupados donde termina el recorrido de la mirada.',
          '- Una idea visual en lugar de decoración: imagen y palabras forman una sola composición.',
          '- Todo lo importante al menos un 5 % hacia dentro desde los bordes; para impresión, añade 3 mm de sangrado y mantén la letra pequeña en 8 pt o más.',
          '- No pongas texto sobre zonas recargadas de una imagen; usa un contraste que aguante la impresión y la luz del día.',
        ],
      },
      social: {
        title: 'Para una publicación en redes sociales',
        lines: [
          '- Usa el tamaño de la plataforma: 1080 × 1080, 1080 × 1350 o 1080 × 1920 para una historia (deja el texto clave fuera de los 220 px superiores y los 300 px inferiores).',
          '- Debe detener el desplazamiento en medio segundo: un solo tema, un solo mensaje, un titular de tres a ocho palabras con un tamaño de 80 px o más, nada por debajo de 24 px.',
          '- Un carrusel empieza con un gancho, presenta una idea por diapositiva y termina con el siguiente paso; un mismo sistema visual, una composición distinta en cada diapositiva.',
          '- Contraste alto y pocas palabras; sin letra pequeña ni enlaces o códigos QR que nadie pueda usar en el feed.',
        ],
      },
      doc: {
        title: 'Para un documento',
        lines: [
          '- Páginas A4 o Carta con márgenes de 18 a 25 mm; cuerpo de texto de 10 a 12 pt con un interlineado de aproximadamente 1.45, líneas de 60 a 75 caracteres; niveles de título bien diferenciados, para que puedan formar un índice.',
          '- El estilo destaca en la portada, los títulos, las líneas divisorias y los acentos; las páginas de contenido se mantienen sobrias y legibles y se imprimen bien en escala de grises.',
          '- Empieza con una breve entradilla que exponga la idea; destaca a gran tamaño una cita o una cifra clave como punto focal de una página.',
          '- Tablas con filas de encabezado, números alineados con sus unidades y sin líneas verticales; figuras con pie explicativo.',
          '- Los títulos se mantienen junto a su texto; no dejes una sola línea aislada arriba o abajo de una página; números de página y un encabezado que se repita en las páginas.',
          '- En HTML, añade CSS de impresión (tamaño y márgenes de @page).',
        ],
      },
      card: {
        title: 'Para una tarjeta',
        lines: [
          '- Un formato pequeño y fijo (una invitación de 5 × 7 in, una tarjeta de felicitación, una tarjeta de visita de 85 × 55 mm), con un anverso y, si hace falta, un reverso más discreto.',
          '- Un mensaje principal; los datos esenciales (nombres, fecha, hora, lugar, cómo responder) agrupados y claramente legibles; nada por debajo de 7 pt en una tarjeta de visita ni de 9 pt en el resto.',
          '- Una imagen u ornamento distintivo del estilo; las composiciones centradas van bien para invitaciones y felicitaciones.',
          '- Mantén el texto a 4 mm del borde de corte y añade 3 mm de sangrado para impresión.',
        ],
      },
    },
  },
  subject:
    'Redacta cada indicación para imágenes siguiendo esta plantilla y sustituye `{subject}` por una frase sencilla que enumere todos los elementos que deben aparecer, por ejemplo: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No incluyas texto, logotipos ni rostros en las imágenes.',
}
