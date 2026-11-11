// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Russian (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_RU: Record<PageKind, string> = {
  deck: 'презентации',
  poster: 'плаката',
  site: 'сайта',
  doc: 'документа',
  social: 'публикации в социальных сетях',
  card: 'карточки',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} и ${xs.at(-1)}`

export const PROMPT_RU: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Визуальный характер',
  palette: 'Палитра',
  type: 'Типографика',
  detail: 'Линии, формы и изображения',
  composition: 'Композиция',
  pictures: 'Изображения',
  avoid: 'Исключите',
  accentOnly: 'Лишь лёгкие акценты',
  picture: {
    lead: 'Стиль «{name}»',
    palette: 'Палитра',
    roles: {
      ground: 'фон',
      text: 'графические элементы переднего плана',
      primary: 'основной цвет',
      accent: 'акцент',
      accent2: 'мельчайшие цветовые акценты',
    },
    aspect: 'Соотношение сторон: 3:2 (измените при необходимости)',
    avoid: 'Исключите',
    exclusions: {
      text: 'текст или буквы',
      logos: 'логотипы',
      watermarks: 'водяные знаки',
      brands: 'реальные бренды',
      people: 'реальных людей',
    },
  },
  forKind: (name, kind) => `Создайте шаблон ${KIND_RU[kind]} в стиле «${name}».`,
  forUser: (name) => `Разработайте дизайн в стиле «${name}».`,
  forAi: (name) => `Стиль: «${name}». Создайте дизайн в этом стиле.`,
  reference:
    'Используйте это как ориентир, а не свод правил: сохраните дух стиля и подстройте детали под содержание.',
  roles: {
    ground: 'фон страницы',
    surface: 'панели и карточки',
    text: 'текст',
    muted: 'второстепенный текст',
    primary: 'основной цвет: заголовки, ключевые формы, кнопки',
    accent: 'второй цвет, на меньших участках',
    accent2: 'третий цвет, мельчайшие акценты',
    line: 'линейки и рамки',
  },
  lightSet: 'Светлые страницы',
  darkSet: 'Тёмные страницы',
  voiceLabel: 'Тон текстов',
  cjk: 'Для текста на китайском, японском и корейском',
  heading: 'Заголовки',
  body: 'Основной текст',
  accentFace: 'Цитаты и выделения',
  lines: 'Линии',
  shapes: 'Формы и рамки изображений',
  photos: 'Обработка фотографий',
  icons: 'Значки',
  density: 'Плотность',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'двойная линия',
          thickThin: 'толстая и тонкая линии',
          thinThick: 'тонкая и толстая линии',
          tri: 'тройная линия',
        }[l.compound],
      l.dash &&
        { dashed: 'штриховая', dotted: 'пунктирная из точек', 'dash-dot': 'штрихпунктирная' }[
          l.dash
        ],
      `линейки толщиной ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'изображения, обрезанные по этой форме'
        : s.corners === 0
          ? 'прямые углы'
          : `радиус скругления углов ${Math.round(s.corners * 100)} % короткой стороны`,
      s.shadow && 'мягкая тень',
      s.glow && 'свечение',
      s.outlined && 'карточки с обводкой',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Чередуйте макеты:',
  plan: {
    deck: (l) =>
      `Спланируйте слайды: обложка — макет «${l[0]}», разделители разделов — «${l[1] ?? l[0]}», слайды с содержанием — чередование макетов: ${list(l)}. Не используйте один макет на двух слайдах подряд; у каждого слайда должен быть один ясный зрительный центр.`,
    poster: (l) =>
      `Выберите один макет — «${l[0]}»${l[1] ? ` или «${l[1]}»` : ''} — и придерживайтесь его: один доминирующий элемент, остальные заметно меньше.`,
    site: (l) =>
      `Первый экран — макет «${l[0]}»; ниже чередуйте макеты: ${list(l.slice(1).length ? l.slice(1) : l)}. Во всех разделах используйте единую сетку.`,
    doc: (l) =>
      `Обложка — макет «${l[0]}»; внутренние страницы — «${l[1] ?? l[0]}», страницы с ключевыми материалами — «${l[2] ?? l[0]}».`,
    social: (l) => `Один макет на публикацию: «${l[0]}»; в серии чередуйте макеты: ${list(l)}.`,
    card: (l) =>
      `Лицевая сторона — макет «${l[0]}»; оборотная — более сдержанная, с макетом «${l[1] ?? l[0]}».`,
  },
  examples: {
    title: 'Примеры для изучения',
    intro:
      'Если можете открывать веб-ссылки, сначала изучите эти примеры: они показывают стиль в деле. Воспроизведите визуальный характер (цвет, типографику, линии, фактуру, композицию), но не копируйте содержание, тексты или изображения. Без доступа к сети пропустите их.',
    page: 'Действующая веб-страница в этом стиле',
    picture: 'Изображение в этом стиле',
    preview: 'Дизайн в этом стиле',
    colon: ': ',
  },
  fonts: {
    title: 'Шрифты',
    roles: {
      heading: 'Заголовки',
      body: 'Основной текст',
      accent: 'Цитаты и выделения',
      'zh-heading': 'Заголовки на китайском',
      'zh-body': 'Основной текст на китайском',
      'ja-heading': 'Заголовки на японском',
      'ja-body': 'Основной текст на японском',
      'ko-heading': 'Заголовки на корейском',
      'ko-body': 'Основной текст на корейском',
    },
    gladoffice:
      'Загрузите каждый шрифт с сайта шрифтов GladOffice: поместите его строку в <head> страницы, затем задайте font-family в CSS.',
    google:
      'Загрузите шрифты из Google Fonts: поместите эту строку в <head> страницы, затем задайте font-family каждого шрифта в CSS.',
    googleMissing:
      'Этих шрифтов нет в Google Fonts. Загрузите их с сайта шрифтов GladOffice, добавив отдельную строку для каждого в <head>:',
    download: 'Размещайте файлы шрифтов вместе со страницей. Для каждого шрифта ниже:',
    steps: [
      '1. Скачайте все его zip-архивы и распакуйте их в папку шрифта рядом со страницей; сохраните там файл лицензии (во всех архивах он одинаковый).',
      '2. Поместите его строки в <head> страницы.',
      '3. Задайте его font-family в CSS.',
    ],
    zip: 'Архив',
    folder: 'Папка',
    fallback:
      'Если шрифт не загрузится, используйте ближайшее общее семейство (serif, sans-serif, monospace или cursive по ситуации), а не другой шрифт с конкретным названием.',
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
  forUserKind: (name, kind) => `Разработайте дизайн ${KIND_RU[kind]} в стиле «${name}».`,
  subject:
    'Для каждого изображения используйте этот образец запроса, заменив `{subject}` одним простым предложением со всеми нужными элементами, например: «Сюжет: натюрморт на столе: круглый керамический чайник, две маленькие чашки и закрытая книга». Без текста, логотипов и лиц на изображениях.',
}
