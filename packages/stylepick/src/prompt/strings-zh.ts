// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Simplified Chinese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ZH: Record<PageKind, string> = {
  deck: '演示文稿',
  poster: '海报',
  site: '网站',
  doc: '文档',
  social: '社交媒体帖子',
  card: '卡片',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('、')}和${xs.at(-1)}`

export const PROMPT_ZH: PromptStrings = {
  punct: { colon: '：', stop: '。', space: '', open: '（', close: '）' },
  look: '整体观感',
  palette: '配色',
  type: '字体',
  detail: '线条、形状和图片',
  composition: '构图',
  pictures: '配图',
  avoid: '避免使用',
  accentOnly: '轻量点缀',
  picture: {
    lead: '{name}风格',
    palette: '配色',
    roles: {
      ground: '底色',
      text: '前景笔触',
      primary: '主色',
      accent: '点缀色',
      accent2: '细微点缀色',
    },
    aspect: '宽高比：3:2（可按需更改）',
    avoid: '避免',
    exclusions: {
      text: '文字或字母',
      logos: '标志',
      watermarks: '水印',
      brands: '真实品牌',
      people: '真实人物',
    },
  },
  forKind: (name, kind) => `制作${name}风格的${KIND_ZH[kind]}模板。`,
  forUser: (name) => `以${name}风格进行设计。`,
  forAi: (name) => `风格：${name}。按此风格完成设计。`,
  reference: '这些说明仅供参考，并非硬性规则：保留风格的精髓，根据内容调整细节。',
  roles: {
    ground: '页面底色',
    surface: '面板和卡片',
    text: '文字',
    muted: '次要文字',
    primary: '主色：标题、主要形状和按钮',
    accent: '第二色，用于较小区域',
    accent2: '第三色，仅用于细微点缀',
    line: '分隔线和边框',
  },
  lightSet: '浅色页面',
  darkSet: '深色页面',
  voiceLabel: '文案语气',
  cjk: '中文、日文和韩文字体',
  heading: '标题',
  body: '正文',
  accentFace: '引文和重点文字',
  lines: '线条',
  shapes: '形状和图片框',
  photos: '照片处理',
  icons: '图标',
  density: '信息密度',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: '双线', thickThin: '粗细双线', thinThick: '细粗双线', tri: '三重线' }[l.compound],
      l.dash && { dashed: '虚线', dotted: '点线', 'dash-dot': '点划线' }[l.dash],
      `宽${l.px}px的分隔线`,
    ]
      .filter(Boolean)
      .join('、'),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? '图片按此形状裁切'
        : s.corners === 0
          ? '直角'
          : `圆角半径为短边的${Math.round(s.corners * 100)}％`,
      s.shadow && '柔和阴影',
      s.glow && '发光',
      s.outlined && '带描边的卡片',
    ]
      .filter(Boolean)
      .join('、'),
  vary: '交替使用以下版式：',
  plan: {
    deck: (l) =>
      `规划幻灯片：封面采用${l[0]}，章节分隔页采用${l[1] ?? l[0]}，内容页交替使用${list(l)}。相邻两页不要使用相同版式；每页设一个明确的视觉焦点。`,
    poster: (l) =>
      `选定一种版式：${l[0]}${l[1] ? `或${l[1]}` : ''}，并贯彻到底：一个元素占据主导，其余元素都要明显小于它。`,
    site: (l) =>
      `首屏采用${l[0]}；下方各区块在统一网格上交替使用${list(l.slice(1).length ? l.slice(1) : l)}。`,
    doc: (l) => `封面采用${l[0]}；内页采用${l[1] ?? l[0]}，专题页采用${l[2] ?? l[0]}。`,
    social: (l) => `每篇帖子只用一种版式，即${l[0]}；系列帖子轮换使用${list(l)}。`,
    card: (l) => `正面采用${l[0]}；背面采用${l[1] ?? l[0]}，视觉表现更克制。`,
  },
  examples: {
    colon: '：',
    title: '参考示例',
    intro:
      '若能打开网页链接，请先研究以下示例，了解此风格的实际运用。参照其视觉表现（配色、字体、线条、质感、构图），不得照搬内容、文字或图片。无法访问网页时跳过。',
    page: '此风格的在线网页',
    picture: '此风格的图片',
    preview: '此风格的设计作品',
  },
  fonts: {
    colon: '：',
    title: '加载字体',
    roles: {
      heading: '标题',
      body: '正文',
      accent: '引文和重点文字',
      'zh-heading': '中文标题',
      'zh-body': '中文正文',
      'ja-heading': '日文标题',
      'ja-body': '日文正文',
      'ko-heading': '韩文标题',
      'ko-body': '韩文正文',
    },
    gladoffice:
      '从GladOffice字体站加载每种字体：将各自对应的代码行放入页面的<head>，再在CSS中设置其font-family。',
    google:
      '从Google Fonts加载字体：将此代码行放入页面的<head>，再在CSS中分别设置各字体的font-family。',
    googleMissing:
      '以下字体未收录于Google Fonts，请改从GladOffice字体站加载，并将每种字体各自对应的代码行放入<head>：',
    download: '将字体文件与页面一同部署。对下方每种字体分别执行以下步骤：',
    steps: [
      '1. 下载该字体的每个zip压缩包，将它们全部解压到页面文件旁该字体对应的同一文件夹中，并保留其中的许可证文件（每个zip压缩包都包含同一份许可证文件）。',
      '2. 将该字体对应的所有代码行放入页面的<head>。',
      '3. 在CSS中设置该字体的font-family。',
    ],
    zip: '压缩包',
    folder: '文件夹',
    fallback:
      '若某种字体加载失败，回退到最接近的通用字体族（根据情况选择serif、sans-serif、monospace或cursive），不要改用另一款具体字体。',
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
  forUserKind: (name, kind) => `以${name}风格设计${KIND_ZH[kind]}。`,
  subject:
    '每张图片的提示词都按上述模板编写，将`{subject}`替换为一句直白的描述，列出所有必须出现的元素，例如：“Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.”图片中不得出现文字、标志或人脸。',
}
