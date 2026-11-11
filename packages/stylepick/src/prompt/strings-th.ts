// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Thai (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_TH: Record<PageKind, string> = {
  deck: 'งานนำเสนอ',
  poster: 'โปสเตอร์',
  site: 'เว็บไซต์',
  doc: 'เอกสาร',
  social: 'โพสต์โซเชียลมีเดีย',
  card: 'การ์ด',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} และ ${xs.at(-1)}`

export const PROMPT_TH: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'ลักษณะภาพ',
  palette: 'ชุดสี',
  type: 'การจัดตัวอักษร',
  detail: 'เส้น รูปทรง และภาพ',
  composition: 'องค์ประกอบ',
  pictures: 'ภาพ',
  avoid: 'สิ่งที่ควรหลีกเลี่ยง',
  accentOnly: 'ใช้แต้มเพียงเล็กน้อย',
  picture: {
    lead: 'สไตล์ {name}',
    palette: 'ชุดสี',
    roles: {
      ground: 'พื้นหลัง',
      text: 'ลายเส้นและองค์ประกอบด้านหน้า',
      primary: 'สีหลัก',
      accent: 'สีเน้น',
      accent2: 'สีแต้มในส่วนที่เล็กที่สุด',
    },
    aspect: 'อัตราส่วนภาพ: 3:2 (ปรับได้ตามต้องการ)',
    avoid: 'สิ่งที่ควรหลีกเลี่ยง',
    exclusions: {
      text: 'ข้อความหรือตัวอักษร',
      logos: 'โลโก้',
      watermarks: 'ลายน้ำ',
      brands: 'แบรนด์จริง',
      people: 'บุคคลจริง',
    },
  },
  forKind: (name, kind) => `สร้างเทมเพลต${KIND_TH[kind]}ในสไตล์ ${name}.`,
  forUser: (name) => `ออกแบบในสไตล์ ${name}.`,
  forAi: (name) => `สไตล์: ${name}. ออกแบบโดยใช้สไตล์นี้.`,
  reference:
    'ใช้ข้อมูลนี้เป็นแนวทาง ไม่ใช่กฎตายตัว รักษาเอกลักษณ์ของสไตล์และปรับรายละเอียดให้เข้ากับเนื้อหา',
  roles: {
    ground: 'พื้นหลังของหน้า',
    surface: 'แผงและการ์ด',
    text: 'ข้อความ',
    muted: 'ข้อความรอง',
    primary: 'สีหลัก: หัวเรื่อง รูปทรงสำคัญ ปุ่ม',
    accent: 'สีที่สอง ใช้ในพื้นที่เล็กกว่า',
    accent2: 'สีที่สาม ใช้แต้มเพียงเล็กน้อยที่สุด',
    line: 'เส้นคั่นและเส้นขอบ',
  },
  lightSet: 'หน้าพื้นสว่าง',
  darkSet: 'หน้าพื้นมืด',
  voiceLabel: 'น้ำเสียงของข้อความ',
  cjk: 'สำหรับข้อความภาษาจีน ญี่ปุ่น และเกาหลี',
  heading: 'หัวเรื่อง',
  body: 'เนื้อความ',
  accentFace: 'ข้อความอ้างอิงและส่วนที่เน้น',
  lines: 'เส้น',
  shapes: 'รูปทรงและกรอบภาพ',
  photos: 'การตกแต่งภาพถ่าย',
  icons: 'ไอคอน',
  density: 'ความหนาแน่น',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'เส้นคู่',
          thickThin: 'เส้นหนาคู่กับเส้นบาง',
          thinThick: 'เส้นบางคู่กับเส้นหนา',
          tri: 'เส้นสามชั้น',
        }[l.compound],
      l.dash && { dashed: 'เส้นประ', dotted: 'เส้นจุด', 'dash-dot': 'เส้นประสลับจุด' }[l.dash],
      `เส้นคั่นหนา ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'ตัดภาพตามรูปทรงนี้'
        : s.corners === 0
          ? 'มุมเหลี่ยม'
          : `มุมมนรัศมี ${Math.round(s.corners * 100)} % ของด้านสั้น`,
      s.shadow && 'เงานุ่ม',
      s.glow && 'แสงเรือง',
      s.outlined && 'การ์ดมีเส้นขอบ',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'สลับใช้เค้าโครงต่อไปนี้:',
  plan: {
    deck: (l) =>
      `วางแผนสไลด์: ปกใช้เค้าโครง “${l[0]}” หน้าแบ่งส่วนใช้ “${l[1] ?? l[0]}” และสไลด์เนื้อหาสลับใช้ ${list(l)} ห้ามใช้เค้าโครงเดียวกันสองสไลด์ติดกัน ให้แต่ละสไลด์มีจุดเด่นชัดเจนเพียงจุดเดียว.`,
    poster: (l) =>
      `เลือกเค้าโครงเดียว คือ “${l[0]}”${l[1] ? ` หรือ “${l[1]}”` : ''} แล้วใช้ให้ชัดเจน มีองค์ประกอบหลักหนึ่งชิ้น ส่วนอื่นเล็กกว่าอย่างเห็นได้ชัด.`,
    site: (l) =>
      `ส่วนเปิดหน้าใช้เค้าโครง “${l[0]}” ส่วนด้านล่างสลับใช้ ${list(l.slice(1).length ? l.slice(1) : l)} โดยใช้กริดเดียวกันตลอด.`,
    doc: (l) =>
      `ปกใช้เค้าโครง “${l[0]}” หน้าด้านในใช้ “${l[1] ?? l[0]}” และหน้าที่เน้นเนื้อหาพิเศษใช้ “${l[2] ?? l[0]}”.`,
    social: (l) => `แต่ละโพสต์ใช้เค้าโครงเดียว คือ “${l[0]}” หากทำเป็นชุดให้สลับใช้ ${list(l)}.`,
    card: (l) => `ด้านหน้าใช้เค้าโครง “${l[0]}” ด้านหลังเรียบกว่า โดยใช้ “${l[1] ?? l[0]}”.`,
  },
  examples: {
    title: 'ตัวอย่างที่ควรศึกษา',
    intro:
      'หากเปิดลิงก์เว็บได้ ให้ศึกษาตัวอย่างเหล่านี้ก่อน เพื่อดูการใช้สไตล์จริง ทำให้ได้ลักษณะภาพเดียวกัน (สี ตัวอักษร เส้น พื้นผิว องค์ประกอบ) แต่ห้ามคัดลอกเนื้อหา ถ้อยคำ หรือภาพ หากเข้าเว็บไม่ได้ให้ข้ามส่วนนี้',
    page: 'หน้าเว็บที่ใช้งานจริงในสไตล์นี้',
    picture: 'ภาพในสไตล์นี้',
    preview: 'งานออกแบบในสไตล์นี้',
    colon: ': ',
  },
  fonts: {
    title: 'แบบอักษร',
    roles: {
      heading: 'หัวเรื่อง',
      body: 'เนื้อความ',
      accent: 'ข้อความอ้างอิงและส่วนที่เน้น',
      'zh-heading': 'หัวเรื่องภาษาจีน',
      'zh-body': 'เนื้อความภาษาจีน',
      'ja-heading': 'หัวเรื่องภาษาญี่ปุ่น',
      'ja-body': 'เนื้อความภาษาญี่ปุ่น',
      'ko-heading': 'หัวเรื่องภาษาเกาหลี',
      'ko-body': 'เนื้อความภาษาเกาหลี',
    },
    gladoffice:
      'โหลดแบบอักษรแต่ละชุดจากเว็บไซต์แบบอักษรของ GladOffice โดยวางบรรทัดของชุดนั้นใน <head> ของหน้า แล้วกำหนด font-family ใน CSS',
    google:
      'โหลดแบบอักษรจาก Google Fonts โดยวางบรรทัดนี้ใน <head> ของหน้า แล้วกำหนด font-family ของแต่ละชุดใน CSS',
    googleMissing:
      'แบบอักษรเหล่านี้ไม่มีใน Google Fonts ให้โหลดจากเว็บไซต์แบบอักษรของ GladOffice แทน โดยวางบรรทัดของแต่ละชุดใน <head>:',
    download: 'ให้บริการไฟล์แบบอักษรพร้อมกับหน้าเว็บ สำหรับแบบอักษรแต่ละชุดด้านล่าง:',
    steps: [
      '1. ดาวน์โหลดไฟล์ zip ทุกไฟล์ของชุดนั้น แล้วแตกทั้งหมดลงในโฟลเดอร์ของชุดนั้นข้างไฟล์หน้าเว็บ เก็บไฟล์สัญญาอนุญาตไว้ด้วย (ทุก zip มีไฟล์สัญญาอนุญาตเดียวกัน)',
      '2. วางบรรทัดของชุดนั้นใน <head> ของหน้า',
      '3. กำหนด font-family ของชุดนั้นใน CSS',
    ],
    zip: 'ไฟล์บีบอัด',
    folder: 'โฟลเดอร์',
    fallback:
      'หากโหลดแบบอักษรไม่ได้ ให้ใช้ตระกูลทั่วไปที่ใกล้เคียงที่สุด (serif, sans-serif, monospace หรือ cursive ตามความเหมาะสม) ห้ามเปลี่ยนไปใช้แบบอักษรอื่นที่ระบุชื่อเฉพาะ',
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
  forUserKind: (name, kind) => `ออกแบบ${KIND_TH[kind]}ในสไตล์ ${name}.`,
  subject:
    'เขียนพรอมป์ต์แต่ละภาพตามแม่แบบนี้ โดยแทน `{subject}` ด้วยประโยคเรียบง่ายหนึ่งประโยคที่ระบุทุกองค์ประกอบที่ต้องมี เช่น “เนื้อหาภาพ: ภาพหุ่นนิ่งบนโต๊ะ ประกอบด้วยกาน้ำชาเซรามิกทรงกลม ถ้วยเล็กสองใบ และหนังสือปิดอยู่หนึ่งเล่ม” ห้ามมีข้อความ โลโก้ หรือใบหน้าในภาพ',
}
