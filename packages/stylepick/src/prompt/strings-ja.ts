// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Japanese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_JA: Record<PageKind, string> = {
  deck: 'スライド資料',
  poster: 'ポスター',
  site: 'ウェブサイト',
  doc: '文書',
  social: 'ソーシャルメディア投稿',
  card: 'カード',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('、')}と${xs.at(-1)}`

export const PROMPT_JA: PromptStrings = {
  punct: { colon: '：', stop: '。', space: '', open: '（', close: '）' },
  look: 'ビジュアルの方向性',
  palette: '配色',
  type: '書体',
  detail: '線・図形・画像',
  composition: '構成',
  pictures: '画像',
  avoid: '避ける表現',
  accentOnly: 'さりげないアクセントとして',
  picture: {
    lead: '{name}の画風',
    palette: '配色',
    roles: {
      ground: '地色',
      text: '前景の描線',
      primary: '主色',
      accent: '差し色',
      accent2: '細部の差し色',
    },
    aspect: 'アスペクト比：3:2（必要に応じて変更可）',
    avoid: '避けるもの',
    exclusions: {
      text: '文字やレタリング',
      logos: 'ロゴ',
      watermarks: '透かし',
      brands: '実在のブランド',
      people: '実在の人物',
    },
  },
  forKind: (name, kind) => `${name}のスタイルで${KIND_JA[kind]}のテンプレートを制作してください。`,
  forUser: (name) => `${name}のスタイルでデザインしてください。`,
  forAi: (name) => `スタイル：${name}。このスタイルでデザインしてください。`,
  reference:
    '以下は厳密な規則ではなく、参考となる指針です。スタイルの持ち味を保ちながら、内容に合わせて細部を調整してください。',
  roles: {
    ground: 'ページの地色',
    surface: 'パネルとカード',
    text: '文字',
    muted: '補助的な文字',
    primary: 'メインカラー：見出し、主要な図形、ボタン',
    accent: '第2の色：小さめの領域に使用',
    accent2: '第3の色：ごく小さなアクセントに使用',
    line: '罫線と枠線',
  },
  lightSet: '明るいページ',
  darkSet: '暗いページ',
  voiceLabel: '文章のトーン',
  cjk: '中国語・日本語・韓国語の文字用',
  heading: '見出し',
  body: '本文',
  accentFace: '引用と強調',
  lines: '線',
  shapes: '図形と画像フレーム',
  photos: '写真の処理',
  icons: 'アイコン',
  density: '情報密度',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: '二重線', thickThin: '太線と細線', thinThick: '細線と太線', tri: '三重線' }[
          l.compound
        ],
      l.dash && { dashed: '破線', dotted: '点線', 'dash-dot': '一点鎖線' }[l.dash],
      `太さ${l.px}pxの罫線`,
    ]
      .filter(Boolean)
      .join('、'),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'この形に画像を切り抜く'
        : s.corners === 0
          ? '角丸なし'
          : `角丸の半径は短辺の${Math.round(s.corners * 100)}％`,
      s.shadow && '柔らかな影',
      s.glow && '光彩',
      s.outlined && '輪郭線付きのカード',
    ]
      .filter(Boolean)
      .join('、'),
  vary: '使い分けるレイアウト：',
  plan: {
    deck: (l) =>
      `スライド構成：表紙には${l[0]}、セクションの扉には${l[1] ?? l[0]}を使い、内容のスライドでは${list(l)}を交互に使ってください。同じレイアウトを2枚続けて使わず、各スライドに明確な視線の焦点を1つ設けてください。`,
    poster: (l) =>
      `${l[0]}${l[1] ? `または${l[1]}` : ''}からレイアウトを1つ選び、徹底してください。主役となる要素を1つ置き、ほかの要素は明らかに小さくしてください。`,
    site: (l) =>
      `ファーストビューには${l[0]}を使い、それ以降のセクションでは共通のグリッド上で${list(l.slice(1).length ? l.slice(1) : l)}を交互に使ってください。`,
    doc: (l) =>
      `表紙には${l[0]}、本文ページには${l[1] ?? l[0]}、特集ページには${l[2] ?? l[0]}を使ってください。`,
    social: (l) =>
      `1つの投稿には${l[0]}のレイアウトだけを使い、シリーズ全体では${list(l)}を順に使い分けてください。`,
    card: (l) =>
      `表面には${l[0]}、裏面には${l[1] ?? l[0]}を使い、裏面はより控えめにまとめてください。`,
  },
  examples: {
    colon: '：',
    title: '参考にする作例',
    intro:
      'ウェブリンクを開ける場合は、まず以下の作例を見てください。このスタイルの使い方が分かります。配色、書体、線、質感、構成を参考にし、内容や文章、画像は決してコピーしないでください。ウェブにアクセスできない場合は省略してください。',
    page: 'このスタイルの公開ウェブページ',
    picture: 'このスタイルの画像',
    preview: 'このスタイルのデザイン',
  },
  fonts: {
    colon: '：',
    title: 'フォントの読み込み',
    roles: {
      heading: '見出し',
      body: '本文',
      accent: '引用と強調',
      'zh-heading': '中国語の見出し',
      'zh-body': '中国語の本文',
      'ja-heading': '日本語の見出し',
      'ja-body': '日本語の本文',
      'ko-heading': '韓国語の見出し',
      'ko-body': '韓国語の本文',
    },
    gladoffice:
      '各フォントをGladOfficeのフォントサイトから読み込んでください。それぞれの行をページの<head>に入れ、CSSでfont-familyを指定してください。',
    google:
      'Google Fontsからフォントを読み込んでください。この行をページの<head>に入れ、CSSで各フォントのfont-familyを指定してください。',
    googleMissing:
      '以下のフォントはGoogle Fontsにないため、GladOfficeのフォントサイトから読み込んでください。<head>にそれぞれ専用の行を入れてください：',
    download:
      'フォントファイルをページと一緒に配信してください。以下のフォントごとに、次の手順を行ってください：',
    steps: [
      '1. そのフォントのすべてのzipをダウンロードし、ページと同じ場所にある、そのフォント専用の同じフォルダーにすべて解凍してください。ライセンスファイルもその中に残してください（どのzipにも同じライセンスファイルが含まれています）。',
      '2. そのフォントのすべての行をページの<head>に入れてください。',
      '3. CSSでそのフォントのfont-familyを指定してください。',
    ],
    zip: 'ZIP',
    folder: 'フォルダー',
    fallback:
      'フォントを読み込めない場合は、最も近い総称フォントファミリー（用途に合うserif、sans-serif、monospace、cursiveのいずれか）に切り替えてください。別の名前付きフォントには切り替えないでください。',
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
  forUserKind: (name, kind) => `${name}のスタイルで${KIND_JA[kind]}をデザインしてください。`,
  subject:
    '各画像のプロンプトはこのテンプレートに従い、`{subject}`を、必ず描く要素をすべて挙げた平易な1文に置き換えてください。例：「Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.」画像には文字、ロゴ、顔を含めないでください。',
}
