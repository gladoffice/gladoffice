// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Korean (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_KO: Record<PageKind, string> = {
  deck: '슬라이드 자료',
  poster: '포스터',
  site: '웹사이트',
  doc: '문서',
  social: '소셜 미디어 게시물',
  card: '카드',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} 및 ${xs.at(-1)}`

export const PROMPT_KO: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: '시각적 방향',
  palette: '색상 팔레트',
  type: '서체',
  detail: '선, 도형 및 이미지',
  composition: '구성',
  pictures: '이미지',
  avoid: '피할 요소',
  accentOnly: '은은한 포인트로 활용',
  picture: {
    lead: '{name} 스타일',
    palette: '색상 팔레트',
    roles: {
      ground: '바탕색',
      text: '전경의 선',
      primary: '주조색',
      accent: '강조색',
      accent2: '세부 강조색',
    },
    aspect: '가로세로비: 3:2 (필요에 따라 변경 가능)',
    avoid: '피할 요소',
    exclusions: {
      text: '글자나 레터링',
      logos: '로고',
      watermarks: '워터마크',
      brands: '실제 브랜드',
      people: '실제 인물',
    },
  },
  forKind: (name, kind) => `${name} 스타일의 ${KIND_KO[kind]} 템플릿을 만드세요.`,
  forUser: (name) => `${name} 스타일로 디자인하세요.`,
  forAi: (name) => `스타일: ${name}. 이 스타일로 디자인하세요.`,
  reference:
    '다음 내용은 엄격한 규칙이 아닌 참고 지침입니다. 스타일의 본질을 유지하면서 콘텐츠에 맞게 세부 사항을 조정하세요.',
  roles: {
    ground: '페이지 바탕',
    surface: '패널 및 카드',
    text: '텍스트',
    muted: '보조 텍스트',
    primary: '주 색상: 제목, 주요 도형 및 버튼',
    accent: '두 번째 색상, 더 작은 영역에 사용',
    accent2: '세 번째 색상, 가장 작은 포인트에 사용',
    line: '구분선 및 테두리',
  },
  lightSet: '밝은 페이지',
  darkSet: '어두운 페이지',
  voiceLabel: '문구의 어조',
  cjk: '중국어, 일본어 및 한국어 텍스트용',
  heading: '제목',
  body: '본문',
  accentFace: '인용문 및 강조 문구',
  lines: '선',
  shapes: '도형 및 이미지 프레임',
  photos: '사진 처리',
  icons: '아이콘',
  density: '정보 밀도',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: '이중선',
          thickThin: '굵은 선과 가는 선',
          thinThick: '가는 선과 굵은 선',
          tri: '삼중선',
        }[l.compound],
      l.dash && { dashed: '파선', dotted: '점선', 'dash-dot': '일점쇄선' }[l.dash],
      `${l.px} px 두께의 구분선`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? '이 모양으로 이미지를 자르기'
        : s.corners === 0
          ? '직각 모서리'
          : `짧은 변의 ${Math.round(s.corners * 100)}%를 반지름으로 한 둥근 모서리`,
      s.shadow && '부드러운 그림자',
      s.glow && '광선 효과',
      s.outlined && '윤곽선이 있는 카드',
    ]
      .filter(Boolean)
      .join(', '),
  vary: '번갈아 사용할 레이아웃:',
  plan: {
    deck: (l) =>
      `슬라이드 구성: 표지에는 ${l[0]}, 섹션 구분 슬라이드에는 ${l[1] ?? l[0]} 레이아웃을 사용하고, 본문 슬라이드에서는 ${list(l)} 레이아웃을 번갈아 사용하세요. 같은 레이아웃을 두 슬라이드에 연속으로 사용하지 말고, 각 슬라이드에 시선이 모이는 명확한 초점을 하나씩 두세요.`,
    poster: (l) =>
      `${l[0]}${l[1] ? ` 또는 ${l[1]}` : ''} 중 하나의 레이아웃을 선택해 끝까지 유지하세요. 하나의 요소를 주인공으로 삼고, 나머지는 모두 확실히 작게 배치하세요.`,
    site: (l) =>
      `첫 화면에는 ${l[0]} 레이아웃을 사용하고, 그 아래 섹션들은 공통 그리드 위에서 ${list(l.slice(1).length ? l.slice(1) : l)} 레이아웃을 번갈아 사용하세요.`,
    doc: (l) =>
      `표지에는 ${l[0]}, 내지에는 ${l[1] ?? l[0]}, 특집 페이지에는 ${l[2] ?? l[0]} 레이아웃을 사용하세요.`,
    social: (l) =>
      `게시물마다 ${l[0]} 레이아웃 하나만 사용하고, 시리즈 전체에서는 ${list(l)} 레이아웃을 돌아가며 사용하세요.`,
    card: (l) =>
      `앞면에는 ${l[0]}, 뒷면에는 ${l[1] ?? l[0]} 레이아웃을 사용하되 뒷면은 더 차분하게 구성하세요.`,
  },
  examples: {
    colon: ': ',
    title: '참고할 예시',
    intro:
      '웹 링크를 열 수 있다면 먼저 다음 예시를 살펴보세요. 이 스타일을 실제로 적용한 사례입니다. 색상, 서체, 선, 질감, 구성 등 시각적 특징을 따르되, 콘텐츠나 문구, 이미지는 복사하지 마세요. 웹에 접속할 수 없다면 건너뛰세요.',
    page: '이 스타일로 만든 실제 웹페이지',
    picture: '이 스타일의 이미지',
    preview: '이 스타일의 디자인',
  },
  fonts: {
    colon: ': ',
    title: '글꼴 불러오기',
    roles: {
      heading: '제목',
      body: '본문',
      accent: '인용문 및 강조 문구',
      'zh-heading': '중국어 제목',
      'zh-body': '중국어 본문',
      'ja-heading': '일본어 제목',
      'ja-body': '일본어 본문',
      'ko-heading': '한국어 제목',
      'ko-body': '한국어 본문',
    },
    gladoffice:
      '각 글꼴을 GladOffice 글꼴 사이트에서 불러오세요. 해당 글꼴의 코드 줄을 페이지의 <head>에 넣고, CSS에서 font-family를 지정하세요.',
    google:
      'Google Fonts에서 글꼴을 불러오세요. 이 코드 줄을 페이지의 <head>에 넣고, CSS에서 각 글꼴의 font-family를 지정하세요.',
    googleMissing:
      '다음 글꼴은 Google Fonts에 없으므로 GladOffice 글꼴 사이트에서 불러오세요. 각 글꼴의 코드 줄을 <head>에 하나씩 넣으세요:',
    download: '페이지와 함께 글꼴 파일을 제공하세요. 아래 각 글꼴에 대해 다음을 진행하세요:',
    steps: [
      '1. 해당 글꼴의 zip을 모두 다운로드해 페이지 파일 옆에 있는 해당 글꼴의 같은 폴더에 모두 압축을 풀고, 그 안에 라이선스 파일을 보관하세요(모든 zip에 동일한 라이선스 파일이 들어 있습니다).',
      '2. 해당 글꼴의 코드 줄을 모두 페이지의 <head>에 넣으세요.',
      '3. CSS에서 해당 글꼴의 font-family를 지정하세요.',
    ],
    zip: 'Zip 파일',
    folder: '폴더',
    fallback:
      '글꼴을 불러오지 못하면 가장 가까운 일반 글꼴 계열(상황에 맞게 serif, sans-serif, monospace 또는 cursive)을 대체 글꼴로 사용하세요. 이름이 지정된 다른 글꼴로 대체하지 마세요.',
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
  forUserKind: (name, kind) => `${name} 스타일로 ${KIND_KO[kind]} 디자인을 만드세요.`,
  subject:
    '각 이미지 프롬프트는 이 템플릿에 따라 작성하되, `{subject}`를 반드시 등장해야 할 모든 요소를 나열한 쉬운 문장 하나로 바꾸세요. 예: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." 이미지에는 텍스트, 로고, 얼굴을 넣지 마세요.',
}
