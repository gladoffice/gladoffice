// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Spanish (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ES: Record<PageKind, string> = {
  deck: 'presentación',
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
  designmd: {
    title: '{name} — sistema de diseño',
    intro:
      'Este es el sistema de diseño de este proyecto. Todas las pantallas, páginas y documentos del proyecto siguen este archivo: usa solo estos tokens y reglas, y nunca inventes colores, fuentes, tamaños ni efectos nuevos.',
    colours: 'Tokens de color',
    lightScheme: 'Tema claro',
    darkScheme: 'Tema oscuro',
    oneScheme: 'Este estilo tiene un único tema: mantén estos colores también en modo oscuro.',
    tokens: {
      bg: 'fondo de página',
      surface: 'paneles, tarjetas y campos de entrada',
      text: 'texto de cuerpo y títulos',
      'text-muted': 'texto secundario',
      primary:
        'color principal: botones principales, formas destacadas y enlaces donde el contraste lo permite',
      secondary: 'segundo color, en áreas más pequeñas',
      accent: 'tercer color, para los toques más pequeños',
      border: 'líneas divisorias y bordes',
      'on-primary': 'texto e iconos sobre el color principal',
    },
    css: 'Úsalos siempre como propiedades personalizadas de CSS, nunca como valores sueltos en los componentes:',
    pass: 'Pares de texto que cumplen AA (4.5:1); usa texto solo en estos pares:',
    pair: '{fg} sobre {bg}: {ratio}:1',
    typography: 'Tipografía',
    families: 'Usa estas familias para todos los textos:',
    scale: 'Escala tipográfica: razón {ratio} sobre un cuerpo de 16 px. Usa solo estos tamaños:',
    scaleHead: '| Nivel | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Título 1',
      h2: 'Título 2',
      h3: 'Título 3',
      h4: 'Título 4',
      body: 'Cuerpo',
      small: 'Pequeño',
      caption: 'Leyenda',
    },
    weights: 'Grosores: títulos {heading}, cuerpo de texto {body}, énfasis {bold}.',
    accentWeight: 'Citas y destacados: grosor {accent}.',
    leading:
      'Interlineado: títulos {heading}, cuerpo de texto {body}, cuerpo de texto en chino, japonés y coreano {cjk}.',
    space: 'Espaciado, forma y profundidad',
    spacing:
      'Escala de espaciado; el paso base es de {base} px. Cada margen, separación y relleno es uno de estos pasos:',
    corners: 'Esquinas: pequeña {sm}, media {md}, grande {lg}, completa {full}.',
    pillCorners:
      'Los botones, los campos y los chips son totalmente redondos; las tarjetas y los cuadros de diálogo usan la esquina grande.',
    border: 'Borde: {border}.',
    noBorder: 'Borde: ninguno; separa las áreas con el color de superficie y el espacio.',
    shadows:
      'Sombras: {one} para las partes elevadas, {two} para los cuadros de diálogo y los menús.',
    noShadow: 'Sombras: ninguna; la profundidad viene solo del color y de los bordes.',
    rules: 'Líneas divisorias: {name} ({detail}).',
    surface: 'Superficies: rellenos planos.',
    glass:
      'Superficies: paneles translúcidos sobre un fondo desenfocado (`backdrop-filter: blur(16px)`), con el borde como resalte.',
    texture: 'Textura: {texture}, solo sobre el fondo de página, nunca bajo texto pequeño.',
    components: 'Componentes',
    componentsIntro:
      'Construye cada control a partir de los tokens anteriores. Todos los controles tienen estos estados:',
    states: {
      hover: 'Al pasar el cursor: {hover}.',
      active: 'Activo (pulsado): {active}.',
      focus: 'Focus-visible: {focus}; no lo elimines nunca.',
      disabled: 'Deshabilitado: {disabled}; sin efecto al pasar el cursor.',
      selected: 'Seleccionado: {selected}.',
    },
    parts: {
      primary: 'Botón principal',
      secondary: 'Botón secundario',
      ghost: 'Botón fantasma',
      input: 'Campos y selectores',
      card: 'Tarjetas',
      nav: 'Barra de navegación',
      chip: 'Etiquetas y chips',
      link: 'Enlaces',
      table: 'Tablas',
      dialog: 'Cuadros de diálogo',
      icons: 'Iconos',
    },
    layout: 'Maquetación y diseño adaptable',
    patterns: 'Usa estos patrones de página y alterna entre ellos de una página a otra:',
    grid: 'Cuadrícula: 12 columnas con {gutter} px de separación; contenido de {max} px de ancho como máximo, centrado.',
    breakpoints: 'Puntos de ruptura:',
    steps: {
      small:
        'Por debajo de 640 px: una columna; cada título baja un nivel; márgenes laterales de {margin} px.',
      medium: 'De 640 a 1023 px: hasta 6 columnas; la navegación se contrae en un botón de menú.',
      large: 'De 1024 a 1279 px: 12 columnas y la barra de navegación completa.',
      wide: '1280 px o más: el contenido se mantiene en {max} px; solo crece el espacio a su alrededor.',
    },
    pictures: 'Imágenes',
    photos: 'Tratamiento fotográfico: {photos}.',
    frames: 'Marcos: {name} ({detail}).',
    pattern:
      'Indicación para un modelo de imágenes; sustituye {subject} por lo que muestra la imagen:',
    materials: 'Otros materiales',
    slides:
      'Diapositivas: 1920 × 1080 px; títulos de {title} px (Título 1 × 2); cuerpo de texto de al menos 24 px; una idea por diapositiva; alterna los patrones de página anteriores.',
    documents:
      'Documentos: cuerpo de texto de {body} pt; títulos de {h4}, {h3}, {h2} y {h1} pt; los mismos colores y familias.',
    posters:
      'Carteles: define primero el tamaño Display ({display} px con 1080 px de ancho); todo lo demás, claramente más pequeño.',
    never: 'Nunca',
    tokensOnly:
      'Nunca uses un color, una fuente, un tamaño, una esquina ni una sombra que no sea uno de los tokens anteriores.',
    failing: 'Nunca pongas texto {fg} sobre {bg}: {ratio}:1 no cumple AA.',
  },
  forUserKind: (name, kind) =>
    `Diseña ${kind === 'deck' || kind === 'social' || kind === 'card' ? 'una' : 'un'} ${KIND_ES[kind]} con el estilo ${name}.`,
  subject:
    'Redacta cada indicación para imágenes siguiendo esta plantilla y sustituye `{subject}` por una frase sencilla que enumere todos los elementos que deben aparecer, por ejemplo: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." No incluyas texto, logotipos ni rostros en las imágenes.',
  video: {
    intro: 'Crea un vídeo con el estilo {name}.',
    motion: 'Animación',
    rules: 'Vídeo',
    personalities: {
      calm: 'Tranquilo: sin prisa y suave; nada rebota. Suavizado: ease-out.',
      smooth:
        'Fluido: los elementos se deslizan unos 12 px hasta su posición y se asientan sin sobrepasarla. Suavizado: cubic-bezier(0.22, 1, 0.36, 1), un ease-out marcado.',
      spring:
        'Elástico: los elementos crecen desde el 96 % con un ligero rebasamiento y luego se asientan. Suavizado: de muelle.',
      'stop-motion':
        'Stop motion: cada movimiento en 4 pasos visibles, como si se rodara fotograma a fotograma; cada elemento se posa con una inclinación aleatoria de hasta 1°.',
      showcase:
        'Exhibición: un movimiento distintivo lleva toda la energía; todo lo demás se mantiene sereno. Suavizado: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Títulos y cifras',
      text: 'Texto y botones',
      picture: 'Imágenes',
      other: 'Iconos, gráficos y formas',
    },
    entrance: '{part} entran: {effect}, {ms} ms ({frames} fotogramas)',
    stagger:
      'Desfase de {ms} ms ({frames} fotogramas), hacia fuera desde lo que causó el movimiento; cada elemento empieza cuando el anterior va por un tercio.',
    exit: 'Salidas de {min}–{max} ms, entre un 40 y un 50 % más cortas que la entrada y acelerando, o saliendo con la cámara; nunca un fundido tras una pausa.',
    emphasis: 'Énfasis: {effect}, una sola vez, en la cifra clave o en la llamada a la acción.',
    noEmphasis: 'Énfasis por tamaño y color, no por movimiento.',
    transition:
      'Transición de firma, tomada del medio propio del estilo (el papel se pliega o se rasga, la tinta se corre, una foto se abre a través de un objeto que contiene): {effect}, {ms} ms ({frames} fotogramas), en el corte que más importa.',
    effects: {
      fade: 'fundido',
      'fly-up': 'ascenso hasta su sitio desde abajo',
      'fly-left': 'deslizamiento desde la izquierda',
      zoom: 'crecimiento desde algo más pequeño',
      wipe: 'barrido',
      typewriter: 'escritura letra a letra',
      pulse: 'un pulso',
      grow: 'ligero crecimiento y asentamiento',
      teeter: 'un pequeño balanceo de un lado a otro',
      spin: 'un giro completo',
    },
    transitions: {
      fade: 'el color de fondo brota de un objeto en pantalla y se retira dejando paso al plano siguiente',
      dissolve: 'un corte por coincidencia en una forma o un color que comparten ambos planos',
      push: 'el plano siguiente empuja al anterior en la dirección en que ya se mueven las cosas',
      wipe: 'un barrido con una forma del propio mundo de la imagen (el borde de una página, un trazo, un objeto que cruza el encuadre)',
      zoom: 'la cámara atraviesa un objeto (una ventana, una letra, un punto) hacia el plano siguiente',
      cover: 'el plano siguiente se desliza sobre el anterior tras un objeto que cruza el encuadre',
      uncover: 'el plano anterior se desliza como una página o una carta y deja ver el siguiente',
      split: 'el encuadre se abre a lo largo de una línea de la imagen',
      morph: 'los elementos compartidos viajan a su nuevo lugar',
      circle: 'un iris que se abre desde un objeto en pantalla (un sol, un punto, una lente)',
    },
    frame:
      'Formato: 16:9 (1920 × 1080) o 9:16 (1080 × 1920), 30 fps. Mantén el texto y los rostros dentro de la zona segura, a un 5 % de distancia de cada borde; en 9:16 deja libre además el 15 % superior y el 20 % inferior, donde las aplicaciones colocan sus botones.',
    shots:
      'Planos de {min}–{max} s; cada plano dice qué hace el sujeto (con un verbo de acción: «aparece» no lo es). Alterna de un plano a otro las composiciones anteriores.',
    subject:
      'Filma un sujeto, no una página: {subject}. El sujeto actúa en cada plano (se desplaza, gira, se inclina, se posa) y lleva la mirada a través de los cortes; en la mitad de los planos, como mínimo, algo gira.',
    subjects: {
      photo: 'un recorte de una sola cosa real de las fotos (un barco, una taza, una bicicleta)',
      painting: 'un solo objeto pintado (un barco, una fruta, un pájaro)',
      drawing: 'un solo objeto de trazo lineal que se dibuja solo',
      print:
        'un solo motivo impreso, tallado como una plancha de grabado o un sello (un pájaro, una llave, un sol)',
      craft:
        'un solo objeto de papel o artesanal (un pájaro de papel recortado, un barco plegado, un corazón cosido)',
      digital: 'un solo objeto vectorial plano o pictograma',
      'art-movement': 'un solo objeto dibujado con las formas propias del movimiento',
      'east-asian': 'un solo objeto pintado a pincel (un pez, una rama, la luna)',
      'world-folk': 'un solo motivo popular (un pájaro, una flor, una figura)',
      design:
        'un solo objeto geométrico que se comporta como una cosa real (un disco y un asa: una sartén levantada, inclinada y vuelta a posar)',
      animation: 'un solo personaje o accesorio dibujado en el estilo',
      genre: 'un solo objeto emblemático del género',
      literature: 'un solo objeto del mundo de la historia (un libro, una lámpara, una carta)',
      profession: 'una sola herramienta o producto del oficio',
      'world-contemporary': 'un solo objeto de las calles y las pantallas de esa cultura',
    },
    craft: {
      photo:
        'Que mueva el objetivo: un travelling lento hacia delante, un paso junto a algo cercano y desenfocado, un cambio de foco de cerca a lejos. Una foto que solo crece parece una diapositiva: separa el sujeto del fondo y muévelos a distinta velocidad. Sonido: el lugar (viento, calle, sala), manos sobre las cosas, como mucho un clic de obturador.',
      print:
        'Construye la imagen como una prensa: una tinta plana cada vez, un pelo fuera de registro, y luego se aprieta; las hojas se levantan, giran y se apilan bajo una cámara cenital. Las sombras suaves y los brillos convierten la tinta en luz: quítalos y que cada color llegue entero. Sonido: rodillo, golpe de la prensa, papel que se desliza y se rasga.',
      'east-asian':
        'Que actúe el vacío: la cámara lo recorre como una mano desenrolla un rollo, y la niebla, el agua o el fondo desnudo unen dos lugares. El ornamento de borde a borde no deja dónde mirar: mueve una sola cosa en la zona abierta y que se asiente antes del corte. Sonido: una cuerda pulsada o un golpe de madera entre silencio, agua, papel.',
      painting:
        'Que la pintura haga el cambio: una pincelada pone una forma, una aguada se extiende, un color se cuela bajo el vecino; la cámara se acerca a la superficie, sea trama, relieve o brillo. Una textura que repta sobre una forma en movimiento parece un filtro: fija el grano al soporte y las pinceladas a su objeto. Sonido: cerdas, agua, un trapo sobre la superficie.',
      drawing:
        'Que las marcas lleguen como las hace la mano (línea, punto, frotado, mancha), la forma principal antes que los detalles, la cámara cerca de donde caen. Un dibujo que se traza en todas partes a la vez parece de máquina: que mande un lugar. La línea de un ser vivo puede temblar de dibujo a dibujo; la hoja se queda quieta. Sonido: la herramienta sobre su soporte.',
      craft:
        'Mueve las piezas como lo harían los dedos: deslizar, plegar, abisagrar, posar, con un breve descanso al soltar; cámara baja y cercana. Una pieza que se desliza sin peso parece pegada: deja una lámpara fija, delante o detrás, que responda a cada gesto, y que el papel se arrugue, el hilo se tense, la arcilla se hunda. Sonido: el material tocado, doblado, golpeteado.',
      digital:
        'Mueve según la regla que construye la imagen: los píxeles saltan celdas enteras, los caracteres cambian en su sitio, los contornos se curvan por sus puntos, los sólidos giran bajo una luz fija. Píxeles o caracteres que giran o escalan con suavidad rompen la cuadrícula: redibújalos en cada paso y panea por celdas enteras. Sonido: tonos cortos y limpios, teclas, un zumbido grave.',
      'art-movement':
        'Pon en marcha la idea propia del movimiento: planos que se cruzan, puntos que forman una figura, un cuerpo modelado que gira bajo una luz rasante. Un cuadro conocido con un zoom lento es una diapositiva de museo: crea una escena nueva con sus formas y que actúen una tras otra. Sonido: la herramienta sobre su soporte, y un instrumento o ruido de la época.',
      'world-folk':
        'Que el motivo se haga ante nuestros ojos: crece en el orden en que se teje, borda, talla o pinta, la cámara sigue una cenefa y luego se abre al conjunto. Un motivo deformado o mezclado con el de otra región pierde su sentido: muévelo entero y conserva su simetría. Sonido: el telar, la aguja, el cincel o el pincel trabajando, un patio detrás.',
      design:
        'Mueve por construcción: las piezas se deslizan por los ejes de la maqueta, encajan, se dividen, giran sobre un pivote real; la cámara va recta por un borde o sube por una pared. Si todo se mueve, se pierde el orden: mueve una, que las demás respondan, y acaba el plano en una imagen digna de cartel. Sonido: clics secos, un pestillo, madera, vidrio o acero.',
      animation:
        'Muévete de pose en pose: un pequeño impulso, un cambio rápido y una pausa en la que solo se mueven ojos, pelo o tela, mientras el fondo corre a su ritmo. Una figura suavizada por igual parece flotar: que guíe el peso y se rezaguen las partes sueltas. Sin figura, las marcas saltan y cambian de fotograma a fotograma. Sonido: pasos, tela, un golpe exacto por contacto.',
      genre:
        'Que la luz cree el ambiente antes que los objetos: barre, destella, titila o falla, y el sujeto responde; la cámara halla las cosas tras un borde o siguiendo un rastro. Todo el atrezo del género a la vez es una tienda de disfraces: una pista por plano y el resto fuera de cuadro. Sonido: la sala o el tiempo, y luego un ruido aún sin explicar.',
      literature:
        'Cuéntalo con lo que deja la gente: una puerta entornada, vapor sobre una taza, una lámpara que se apaga; la cámara va de un detalle a lo que significa, y un corte responde una pregunta o la aplaza. Una imagen que repite las palabras de al lado no suma: muestra el momento anterior o posterior. Sonido: una página, una pluma, pasos al lado, y silencio.',
      profession:
        'Muestra el trabajo en su orden real: una herramienta agarra, hace una cosa exacta y el resultado queda a la vista; la cámara va del banco al punto de contacto y vuelve. Apretones de manos e iconos flotantes valen para cualquier oficio: filma el gesto que solo este hace, con la luz de su propio lugar de trabajo. Sonido: esa herramienta en su material, el taller en marcha.',
      'world-contemporary':
        'Muévete como el lugar: un rótulo se enciende por partes, un panel pintado pasa rodando, sube una persiana, se planta una etiqueta de golpe; la cámara pasa a la altura de los ojos y se detiene en una cosa. Un montón de símbolos nacionales es un puesto de recuerdos: elige un objeto diario y que sus colores y desgaste digan el lugar. Sonido: tráfico, voces, una radio.',
    },
  },
  check: {
    strongest:
      'Reserva los recursos más distintivos del estilo para lo que debe verse primero; mantén el cuerpo de texto y los detalles pequeños sencillos y legibles.',
    share: 'aprox. {pct} %',
    ratio: 'Escala tipográfica: cada tamaño es {ratio} veces el del nivel inferior.',
    tiers: {
      display: 'Títulos de gran tamaño',
      heading: 'Títulos',
      label: 'Etiquetas',
      body: 'Cuerpo de texto',
    },
    cases: {
      upper: 'todo en mayúsculas',
      lower: 'en minúsculas',
      title: 'mayúsculas en palabras clave',
      sentence: 'mayúscula inicial de frase',
      'small-caps': 'versalitas',
    },
    tier: '{tier}: {case}, espaciado entre letras de {tracking} em, interlineado de {leading}',
    title: 'Comprueba antes de terminar',
    colours: 'Solo estos colores:',
    shares: 'Solo estos colores, cada uno en aproximadamente la proporción indicada:',
    fonts: 'Solo estas fuentes y grosores: {fonts}.',
    pairs: 'Cuerpo de texto solo en estos pares de colores (4.5:1):',
    large:
      'Los títulos y el texto grande también pueden usar estos pares con un contraste de al menos 3:1:',
    pair: '{fg} sobre {bg} ({ratio}:1)',
    buttons:
      'Etiquetas de botones sobre {bg}: ningún color alcanza 4.5:1; el mejor es {fg}, con {ratio}:1, así que usa texto grande y en negrita.',
    avoid: 'Evita',
    preview:
      'Si puedes previsualizar o renderizar el resultado, examínalo y corrige todo lo que no cumpla esta lista.',
  },
  never: {
    items: {
      colour: 'Paletas de colores',
      fonts: 'Combinaciones de fuentes',
      layout: 'Composiciones',
      motion: 'Animación',
      texture: 'Texturas',
      ornaments: 'Ornamentos',
      charts: 'Estilos de gráficos',
    },
    hues: 'Un color principal o de acento de estos tonos: {hues}',
    hue: {
      red: 'rojo',
      orange: 'naranja',
      yellow: 'amarillo',
      green: 'verde',
      cyan: 'cian',
      blue: 'azul',
      purple: 'morado',
      pink: 'rosa',
    },
    flags: {
      gradient: 'Rellenos degradados',
      shadow: 'Sombras de cualquier tipo',
      'soft-shadow':
        'Sombras suaves y difusas (se permiten las sombras desplazadas de borde nítido)',
      glow: 'Halos',
    },
    rounded: 'Esquinas redondeadas',
    radius: 'Esquinas con un radio superior al {pct} % del lado corto',
  },
}
