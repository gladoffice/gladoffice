// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Arabic (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_AR: Record<PageKind, string> = {
  deck: 'عرض تقديمي',
  poster: 'ملصق',
  site: 'موقع ويب',
  doc: 'مستند',
  social: 'منشور على وسائل التواصل الاجتماعي',
  card: 'بطاقة',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('، ')} و${xs.at(-1)}`

export const PROMPT_AR: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'الطابع البصري',
  palette: 'لوحة الألوان',
  type: 'التنسيق الطباعي',
  detail: 'الخطوط والأشكال والصور',
  composition: 'التكوين',
  pictures: 'الصور',
  avoid: 'تجنب',
  accentOnly: 'بلمسات خفيفة',
  picture: {
    lead: 'بنمط «{name}»',
    palette: 'لوحة الألوان',
    roles: {
      ground: 'الخلفية',
      text: 'آثار الرسم في المقدمة',
      primary: 'اللون الرئيسي',
      accent: 'لون الإبراز',
      accent2: 'أصغر اللمسات اللونية',
    },
    aspect: 'نسبة الأبعاد: 3:2 (عدلها حسب الحاجة)',
    avoid: 'تجنب',
    exclusions: {
      text: 'نصوص أو حروف',
      logos: 'شعارات',
      watermarks: 'علامات مائية',
      brands: 'علامات تجارية حقيقية',
      people: 'أشخاص حقيقيين',
    },
  },
  forKind: (name, kind) => `أنشئ قالب ${KIND_AR[kind]} بنمط «${name}».`,
  forUser: (name) => `صمم بنمط «${name}».`,
  forAi: (name) => `النمط: ${name}. نفذ التصميم بهذا النمط.`,
  reference: 'هذه إرشادات لا قواعد صارمة: احفظ روح النمط وكيّف التفاصيل مع المحتوى.',
  roles: {
    ground: 'خلفية الصفحة',
    surface: 'اللوحات والبطاقات',
    text: 'النص',
    muted: 'النص الثانوي',
    primary: 'اللون الرئيسي: العناوين والأشكال الأساسية والأزرار',
    accent: 'اللون الثاني، لمساحات أصغر',
    accent2: 'اللون الثالث، لأصغر اللمسات',
    line: 'الخطوط الفاصلة والحدود',
  },
  lightSet: 'صفحات فاتحة',
  darkSet: 'صفحات داكنة',
  voiceLabel: 'نبرة النصوص',
  cjk: 'للنصوص الصينية واليابانية والكورية',
  heading: 'العناوين',
  body: 'المتن',
  accentFace: 'اقتباسات وإبراز',
  lines: 'الخطوط',
  shapes: 'الأشكال وإطارات الصور',
  photos: 'معالجة الصور',
  icons: 'الأيقونات',
  density: 'كثافة العناصر',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'خط مزدوج',
          thickThin: 'سميك ثم رفيع',
          thinThick: 'رفيع ثم سميك',
          tri: 'خط ثلاثي',
        }[l.compound],
      l.dash && { dashed: 'متقطع', dotted: 'منقط', 'dash-dot': 'شرطات ونقاط بالتناوب' }[l.dash],
      `خطوط بسماكة ${l.px} px`,
    ]
      .filter(Boolean)
      .join('، '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'صور مقصوصة بهذا الشكل'
        : s.corners === 0
          ? 'زوايا قائمة'
          : `زوايا مستديرة بنصف قطر ${Math.round(s.corners * 100)} % من الضلع الأقصر`,
      s.shadow && 'ظل ناعم',
      s.glow && 'توهج',
      s.outlined && 'بطاقات ذات حدود',
    ]
      .filter(Boolean)
      .join('، '),
  vary: 'تخطيطات للتنويع بينها:',
  plan: {
    deck: (l) =>
      `خطط للشرائح: استخدم ${l[0]} للغلاف، و${l[1] ?? l[0]} لبدايات الأقسام، وناوب بين ${list(l)} لشرائح المحتوى. لا تكرر التخطيط نفسه في شريحتين متتاليتين؛ اجعل لكل شريحة نقطة جذب واضحة.`,
    poster: (l) =>
      `اختر تخطيطا واحدا، ${l[0]}${l[1] ? ` أو ${l[1]}` : ''}، والتزم به: عنصر مهيمن واحد، والباقي أصغر بوضوح.`,
    site: (l) =>
      `استخدم ${l[0]} للقسم الافتتاحي؛ وناوب فيما يلي من أقسام بين ${list(l.slice(1).length ? l.slice(1) : l)} ضمن شبكة موحدة.`,
    doc: (l) =>
      `استخدم ${l[0]} للغلاف، و${l[1] ?? l[0]} للصفحات الداخلية، و${l[2] ?? l[0]} لصفحات الموضوعات البارزة.`,
    social: (l) => `تخطيط واحد لكل منشور، ${l[0]}؛ وناوب بين ${list(l)} ضمن السلسلة.`,
    card: (l) => `استخدم ${l[0]} للوجه الأمامي، و${l[1] ?? l[0]} للوجه الخلفي بتصميم أهدأ.`,
  },
  examples: {
    title: 'أمثلة للدراسة',
    intro:
      'إن أمكنك فتح روابط الويب، فادرس الأمثلة أولا لترى النمط عمليا. استلهم طابعها (اللون والتنسيق الطباعي والخطوط والملمس والتكوين)؛ لا تنسخ محتواها أو نصوصها أو صورها. دون اتصال بالويب، تجاوزها.',
    page: 'صفحة ويب متاحة بهذا النمط',
    picture: 'صورة بهذا النمط',
    preview: 'تصميم بهذا النمط',
    colon: ': ',
  },
  fonts: {
    title: 'الخطوط',
    roles: {
      heading: 'العناوين',
      body: 'المتن',
      accent: 'اقتباسات وإبراز',
      'zh-heading': 'العناوين الصينية',
      'zh-body': 'المتن الصيني',
      'ja-heading': 'العناوين اليابانية',
      'ja-body': 'المتن الياباني',
      'ko-heading': 'العناوين الكورية',
      'ko-body': 'المتن الكوري',
    },
    gladoffice:
      'حمل كل خط من موقع خطوط GladOffice: أضف سطره إلى <head> الصفحة، ثم اضبط font-family له في CSS.',
    google:
      'حمل الخطوط من Google Fonts: أضف هذا السطر إلى <head> الصفحة، ثم اضبط font-family لكل خط في CSS.',
    googleMissing:
      'هذه الخطوط ليست على Google Fonts؛ حملها من موقع خطوط GladOffice بسطر لكل خط في <head>:',
    download: 'استضف ملفات الخطوط مع الصفحة. لكل خط أدناه:',
    steps: [
      '1. نزل كل أرشيفات الخط وفكها في مجلده بجوار الصفحة؛ احتفظ بملف الترخيص فيه (الملف نفسه في كل أرشيف).',
      '2. أضف سطوره إلى <head> الصفحة.',
      '3. اضبط font-family له في CSS.',
    ],
    zip: 'أرشيف مضغوط',
    folder: 'المجلد',
    fallback:
      'إن تعذر تحميل خط، فاستخدم أقرب عائلة عامة مناسبة (serif أو sans-serif أو monospace أو cursive)، لا خطا آخر محددا بالاسم.',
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
  forUserKind: (name, kind) => `صمم بنمط «${name}»؛ المطلوب: ${KIND_AR[kind]}.`,
  subject:
    'اكتب وصف كل صورة وفق هذا النموذج، واستبدل `{subject}` بجملة بسيطة تسمي كل العناصر المطلوبة، مثل: «الموضوع: طبيعة صامتة على سطح طاولة: إبريق شاي خزفي مستدير وفنجانان صغيران وكتاب مغلق». لا نصوص أو شعارات أو وجوه في الصور.',
}
