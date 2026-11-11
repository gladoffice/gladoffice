// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Hebrew (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_HE: Record<PageKind, string> = {
  deck: 'מצגת',
  poster: 'כרזה',
  site: 'אתר',
  doc: 'מסמך',
  social: 'פוסט ברשתות החברתיות',
  card: 'כרטיס',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} וכן ${xs.at(-1)}`

export const PROMPT_HE: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'המראה',
  palette: 'פלטת הצבעים',
  type: 'טיפוגרפיה',
  detail: 'קווים, צורות ותמונות',
  composition: 'קומפוזיציה',
  pictures: 'תמונות',
  avoid: 'ממה להימנע',
  accentOnly: 'בנגיעות קלות',
  picture: {
    lead: 'בסגנון {name}',
    palette: 'פלטת צבעים',
    roles: {
      ground: 'רקע',
      text: 'סימנים בחזית',
      primary: 'צבע ראשי',
      accent: 'צבע הדגשה',
      accent2: 'נגיעות צבע זעירות',
    },
    aspect: 'יחס ממדים: 3:2 (אפשר לשנות לפי הצורך)',
    avoid: 'להימנע',
    exclusions: {
      text: 'טקסט או כיתוב',
      logos: 'סמלי לוגו',
      watermarks: 'סימני מים',
      brands: 'מותגים אמיתיים',
      people: 'אנשים אמיתיים',
    },
  },
  forKind: (name, kind) => `צרו תבנית מסוג ${KIND_HE[kind]} בסגנון ${name}.`,
  forUser: (name) => `עצבו בסגנון ${name}.`,
  forAi: (name) => `סגנון: ${name}. עצבו בסגנון הזה.`,
  reference: 'ראו בזה מקור השראה, לא ספר חוקים: שמרו על רוח הסגנון והתאימו את הפרטים לתוכן.',
  roles: {
    ground: 'רקע העמוד',
    surface: 'משטחים וכרטיסים',
    text: 'טקסט',
    muted: 'טקסט משני',
    primary: 'צבע ראשי: כותרות, צורות מרכזיות, כפתורים',
    accent: 'צבע שני, בשטחים קטנים יותר',
    accent2: 'צבע שלישי, בנגיעות הקטנות ביותר',
    line: 'קווי הפרדה וגבולות',
  },
  lightSet: 'עמודים בהירים',
  darkSet: 'עמודים כהים',
  voiceLabel: 'טון הכתיבה',
  cjk: 'לטקסט בסינית, ביפנית ובקוריאנית',
  heading: 'כותרות',
  body: 'טקסט רץ',
  accentFace: 'ציטוטים והדגשות',
  lines: 'קווים',
  shapes: 'צורות ומסגרות לתמונות',
  photos: 'עיבוד תצלומים',
  icons: 'אייקונים',
  density: 'צפיפות',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'קו כפול',
          thickThin: 'קו עבה ואחריו דק',
          thinThick: 'קו דק ואחריו עבה',
          tri: 'קו משולש',
        }[l.compound],
      l.dash && { dashed: 'מקווקו', dotted: 'מנוקד', 'dash-dot': 'קו ונקודה לסירוגין' }[l.dash],
      `קווי הפרדה בעובי ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'תמונות חתוכות לפי הצורה הזאת'
        : s.corners === 0
          ? 'פינות ישרות'
          : `פינות מעוגלות ברדיוס של ${Math.round(s.corners * 100)} % מהצלע הקצרה`,
      s.shadow && 'צל רך',
      s.glow && 'הילה',
      s.outlined && 'כרטיסים עם קו מתאר',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'פריסות לשימוש לסירוגין:',
  plan: {
    deck: (l) =>
      `תכננו את השקופיות: לשער השתמשו בפריסה ${l[0]}, לפתיחת פרקים בפריסה ${l[1] ?? l[0]}, ובשקופיות התוכן החליפו בין הפריסות ${list(l)}. אל תשתמשו באותה פריסה בשתי שקופיות רצופות; תנו לכל שקופית מוקד ברור אחד.`,
    poster: (l) =>
      `בחרו פריסה אחת, ${l[0]}${l[1] ? ` או ${l[1]}` : ''}, והתמידו בה: אלמנט דומיננטי אחד וכל השאר קטנים ממנו בבירור.`,
    site: (l) =>
      `לאזור הפתיחה השתמשו בפריסה ${l[0]}; באזורים שמתחתיו החליפו בין הפריסות ${list(l.slice(1).length ? l.slice(1) : l)} על גבי גריד אחיד.`,
    doc: (l) =>
      `לשער השתמשו בפריסה ${l[0]}, לעמודים הפנימיים בפריסה ${l[1] ?? l[0]}, ולעמודי תוכן מיוחד בפריסה ${l[2] ?? l[0]}.`,
    social: (l) => `פריסה אחת לפוסט, ${l[0]}; לאורך סדרה החליפו בין הפריסות ${list(l)}.`,
    card: (l) =>
      `לצד הקדמי השתמשו בפריסה ${l[0]}; לצד האחורי בפריסה ${l[1] ?? l[0]}, בעיצוב מאופק יותר.`,
  },
  examples: {
    title: 'דוגמאות ללימוד',
    intro:
      'אם אפשר לפתוח קישורי אינטרנט, עיינו תחילה בדוגמאות האלה: הן מראות את הסגנון בפועל. שחזרו את המראה (צבע, טיפוגרפיה, קווים, מרקם, קומפוזיציה); אל תעתיקו את התוכן, המילים או התמונות. ללא גישה לאינטרנט, דלגו עליהן.',
    page: 'עמוד אינטרנט פעיל בסגנון הזה',
    picture: 'תמונה בסגנון הזה',
    preview: 'עיצוב בסגנון הזה',
    colon: ': ',
  },
  fonts: {
    title: 'גופנים',
    roles: {
      heading: 'כותרות',
      body: 'טקסט רץ',
      accent: 'ציטוטים והדגשות',
      'zh-heading': 'כותרות בסינית',
      'zh-body': 'טקסט רץ בסינית',
      'ja-heading': 'כותרות ביפנית',
      'ja-body': 'טקסט רץ ביפנית',
      'ko-heading': 'כותרות בקוריאנית',
      'ko-body': 'טקסט רץ בקוריאנית',
    },
    gladoffice:
      'טענו כל גופן מאתר הגופנים של GladOffice: הוסיפו את השורה שלו ל-<head> של העמוד והגדירו font-family ב-CSS.',
    google:
      'טענו את הגופנים מתוך Google Fonts: הוסיפו שורה זו ל-<head> של העמוד והגדירו לכל גופן font-family ב-CSS.',
    googleMissing:
      'הגופנים האלה אינם זמינים ב-Google Fonts, טענו אותם מאתר הגופנים של GladOffice, בשורה נפרדת לכל גופן בתוך <head>:',
    download: 'הגישו את קובצי הגופנים יחד עם העמוד. לכל גופן ברשימה:',
    steps: [
      '1. הורידו את כל קובצי ה-zip שלו וחלצו את כולם לתיקייה שלו לצד העמוד; שמרו בה את קובץ הרישיון (כל קובץ zip מכיל את אותו הרישיון).',
      '2. הוסיפו את השורות שלו אל <head> של העמוד.',
      '3. הגדירו את font-family שלו ב-CSS.',
    ],
    zip: 'קובץ zip',
    folder: 'תיקייה',
    fallback:
      'אם גופן לא נטען, עברו למשפחה הגנרית הקרובה ביותר (serif, sans-serif, monospace או cursive, לפי הצורך), לעולם לא לגופן אחר בעל שם מסוים.',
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
  forUserKind: (name, kind) => `עצבו ${KIND_HE[kind]} בסגנון ${name}.`,
  subject:
    'כתבו כל הנחיה לתמונה לפי התבנית הזאת, והחליפו את `{subject}` במשפט פשוט שמציין כל אלמנט שחייב להופיע, למשל: "נושא: טבע דומם על שולחן: קומקום תה עגול מקרמיקה, שתי כוסות קטנות וספר סגור." בלי טקסט, סמלי לוגו או פנים בתמונות.',
}
