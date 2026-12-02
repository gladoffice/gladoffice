// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Korean (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_KO: Record<PageKind, string> = {
  deck: '프레젠테이션',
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
    title: '{name} — 디자인 시스템',
    intro:
      '이 문서는 이 프로젝트의 디자인 시스템입니다. 프로젝트의 모든 화면, 페이지, 문서는 이 파일을 따릅니다. 여기에 있는 토큰과 규칙만 사용하고, 새로운 색상, 글꼴, 크기, 효과를 임의로 만들지 마세요.',
    colours: '색상 토큰',
    lightScheme: '라이트 테마',
    darkScheme: '다크 테마',
    oneScheme: '이 스타일은 테마가 하나뿐입니다. 다크 모드에서도 이 색상을 그대로 유지하세요.',
    tokens: {
      bg: '페이지 배경',
      surface: '패널, 카드, 입력창',
      text: '본문과 제목',
      'text-muted': '보조 텍스트',
      primary: '주 색상: 기본 버튼, 주요 도형, 대비가 충분한 곳의 링크',
      secondary: '두 번째 색상, 더 작은 영역에 사용',
      accent: '세 번째 색상, 가장 작은 포인트에 사용',
      border: '구분선과 테두리',
      'on-primary': '주 색상 위의 텍스트와 아이콘',
    },
    css: '항상 CSS 사용자 지정 속성으로 사용하고, 컴포넌트에 값을 직접 쓰지 마세요:',
    pass: 'AA(4.5:1)를 충족하는 텍스트 조합입니다. 텍스트는 이 조합에서만 사용하세요:',
    pair: '{bg} 위의 {fg}: {ratio}:1',
    typography: '타이포그래피',
    families: '모든 텍스트에 다음 글꼴 계열을 사용하세요:',
    scale: '타입 스케일: 16 px 본문 기준, 비율 {ratio}. 다음 크기만 사용하세요:',
    scaleHead: '| 단계 | px | rem | 토큰 |',
    levels: {
      display: '디스플레이',
      h1: '제목 1',
      h2: '제목 2',
      h3: '제목 3',
      h4: '제목 4',
      body: '본문',
      small: '작은 텍스트',
      caption: '캡션',
    },
    weights: '굵기: 제목 {heading}, 본문 {body}, 강조 {bold}.',
    accentWeight: '인용문 및 강조 문구: 굵기 {accent}.',
    leading: '행간: 제목 {heading}, 본문 {body}, 중국어, 일본어 및 한국어 본문 {cjk}.',
    space: '간격, 형태, 깊이',
    spacing:
      '간격 스케일: 기본 단위는 {base} px입니다. 모든 바깥 여백, 간격, 안쪽 여백은 다음 단계 중 하나여야 합니다:',
    corners: '모서리: 작게 {sm}, 중간 {md}, 크게 {lg}, 완전한 원형 {full}.',
    pillCorners: '버튼, 입력창, 칩은 완전히 둥글게 하고, 카드와 대화상자는 큰 모서리를 사용하세요.',
    border: '테두리: {border}.',
    noBorder: '테두리: 없음. 영역은 표면 색상과 여백으로 구분하세요.',
    shadows: '그림자: 떠 있는 요소에는 {one}, 대화상자와 메뉴에는 {two}.',
    noShadow: '그림자: 없음. 깊이감은 색상과 테두리로만 표현하세요.',
    rules: '구분선: {name}({detail}).',
    surface: '표면: 단색 채우기.',
    glass:
      '표면: 흐린 배경 위의 반투명 패널(`backdrop-filter: blur(16px)`), 테두리는 하이라이트로 사용.',
    texture: '질감: {texture}. 페이지 배경 위에만 사용하고 작은 텍스트 아래에는 절대 두지 마세요.',
    components: '컴포넌트',
    componentsIntro:
      '모든 컨트롤을 위의 토큰으로 구성하세요. 모든 컨트롤에는 다음 상태가 있습니다:',
    states: {
      hover: '호버: {hover}.',
      active: '활성(눌림): {active}.',
      focus: 'Focus-visible: {focus}. 절대 제거하지 마세요.',
      disabled: '비활성: {disabled}. 호버 효과 없음.',
      selected: '선택됨: {selected}.',
    },
    parts: {
      primary: '기본 버튼',
      secondary: '보조 버튼',
      ghost: '고스트 버튼',
      input: '입력창과 선택 상자',
      card: '카드',
      nav: '내비게이션 바',
      chip: '태그와 칩',
      link: '링크',
      table: '표',
      dialog: '대화상자',
      icons: '아이콘',
    },
    layout: '레이아웃과 반응형',
    patterns: '다음 페이지 패턴을 사용하고 페이지마다 번갈아 적용하세요:',
    grid: '그리드: 12열, 거터 {gutter} px, 콘텐츠 최대 너비 {max} px, 가운데 정렬.',
    breakpoints: '중단점:',
    steps: {
      small: '640 px 미만: 1열, 모든 제목을 한 단계씩 줄이고, 좌우 여백은 {margin} px.',
      medium: '640~1023 px: 최대 6열, 내비게이션은 메뉴 버튼으로 접힙니다.',
      large: '1024~1279 px: 12열과 전체 내비게이션 바.',
      wide: '1280 px 이상: 콘텐츠는 {max} px를 유지하고 주변 여백만 넓어집니다.',
    },
    pictures: '이미지',
    photos: '사진 처리: {photos}.',
    frames: '프레임: {name}({detail}).',
    pattern: '이미지 모델용 이미지 프롬프트. {subject} 자리에 이미지에 담을 내용을 넣으세요:',
    materials: '기타 자료',
    slides:
      '슬라이드: 1920 × 1080 px, 제목 {title} px(제목 1의 2배), 본문 최소 24 px, 슬라이드당 아이디어 하나. 위의 페이지 패턴을 번갈아 사용하세요.',
    documents:
      '문서: 본문 {body} pt, 제목 {h4}, {h3}, {h2}, {h1} pt. 색상과 글꼴 계열은 동일하게 사용하세요.',
    posters:
      '포스터: 디스플레이 크기를 먼저 정하고(너비 1080 px 기준 {display} px) 나머지는 확연히 작게 하세요.',
    never: '금지 사항',
    tokensOnly: '위의 토큰에 없는 색상, 글꼴, 크기, 모서리, 그림자는 절대 사용하지 마세요.',
    failing: '{bg} 위에 {fg} 텍스트를 절대 사용하지 마세요: {ratio}:1은 AA를 충족하지 못합니다.',
  },
  forUserKind: (name, kind) => `${name} 스타일로 ${KIND_KO[kind]} 디자인을 만드세요.`,
  subject:
    '각 이미지 프롬프트는 이 템플릿에 따라 작성하되, `{subject}`를 반드시 등장해야 할 모든 요소를 나열한 쉬운 문장 하나로 바꾸세요. 예: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." 이미지에는 텍스트, 로고, 얼굴을 넣지 마세요.',
  video: {
    intro: '{name} 스타일로 동영상을 만드세요.',
    motion: '모션',
    rules: '동영상',
    personalities: {
      calm: '차분함: 서두르지 않고 부드럽게 움직이며, 튀어 오르는 동작은 없습니다. 이징: ease-out.',
      smooth:
        '매끄러움: 요소가 약 12 px 미끄러지듯 이동해 제자리에 자리 잡으며, 목표 위치를 넘어서지 않습니다. 이징: cubic-bezier(0.22, 1, 0.36, 1), 강한 ease-out.',
      spring: '탄력: 요소가 96%에서 커지며 목표 크기를 살짝 넘어섰다가 안정됩니다. 이징: 스프링.',
      'stop-motion':
        '스톱모션: 모든 움직임을 눈에 보이는 4단계로 나누어, 한 프레임씩 촬영한 것처럼 보이게 합니다. 각 요소는 최대 1°의 무작위 기울기로 안착합니다.',
      showcase:
        '쇼케이스: 하나의 시그니처 동작이 에너지를 이끌고, 나머지는 모두 조용히 유지됩니다. 이징: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: '제목과 숫자',
      text: '텍스트와 버튼',
      picture: '이미지',
      other: '아이콘, 차트 및 도형',
    },
    entrance: '{part} 등장: {effect}, {ms} ms ({frames}프레임)',
    stagger:
      '{ms} ms ({frames}프레임) 간격으로 시차를 두되, 움직임을 일으킨 요소에서 바깥쪽으로 퍼져 나가게 하세요. 각 요소는 앞 요소가 3분의 1쯤 진행됐을 때 시작합니다.',
    exit: '퇴장은 {min}–{max} ms로, 등장보다 40–50% 짧고 가속하면서 나가거나 카메라와 함께 빠지게 하세요. 정지한 뒤에 서서히 사라지는 페이드는 쓰지 마세요.',
    emphasis: '강조: {effect}, 한 번만. 핵심 숫자나 행동 유도 요소에 사용하세요.',
    noEmphasis: '강조는 움직임이 아니라 크기와 색상으로 표현하세요.',
    transition:
      '시그니처 전환은 스타일 고유의 매체에서 가져오세요(종이가 접히거나 찢어짐, 잉크가 번짐, 사진 속 사물을 통해 사진이 열림): {effect}, {ms} ms ({frames}프레임). 가장 중요한 컷에 사용하세요.',
    effects: {
      fade: '페이드 인',
      'fly-up': '아래에서 제자리로 올라옴',
      'fly-left': '왼쪽에서 슬라이드 인',
      zoom: '약간 작은 크기에서 확대',
      wipe: '와이프로 등장',
      typewriter: '한 글자씩 타이핑',
      pulse: '한 번 맥동',
      grow: '살짝 커졌다가 안정',
      teeter: '좌우로 살짝 흔들림',
      spin: '한 바퀴 회전',
    },
    transitions: {
      fade: '바탕색이 화면 속 사물에서 쏟아져 나왔다가 걷히며 다음 샷으로 넘어감',
      dissolve: '두 샷이 공유하는 형태나 색을 이용한 매치 컷',
      push: '다음 샷이 이미 움직이던 방향으로 이전 샷을 밀어냄',
      wipe: '화면 속 세계의 형태(페이지 가장자리, 붓 자국, 프레임을 가로지르는 사물)를 이용한 와이프',
      zoom: '카메라가 사물(창문, 글자, 점)을 뚫고 다음 샷으로 들어감',
      cover: '프레임을 가로지르는 사물의 뒤를 따라 다음 샷이 이전 샷 위로 슬라이드해 덮음',
      uncover: '이전 샷이 페이지나 카드처럼 밀려나며 다음 샷이 드러남',
      split: '화면 속 선을 따라 프레임이 갈라짐',
      morph: '공통 요소가 새 위치로 이동함',
      circle: '화면 속 사물(해, 점, 렌즈)에서 조리개가 원형으로 열림',
    },
    frame:
      '화면: 16:9 (1920 × 1080) 또는 9:16 (1080 × 1920), 30 fps. 텍스트와 얼굴은 모든 가장자리에서 5% 안쪽의 안전 영역에 두세요. 9:16에서는 앱이 버튼을 배치하는 상단 15%와 하단 20%도 비워 두세요.',
    shots:
      '샷 길이는 각 {min}–{max} s. 샷마다 피사체가 무엇을 하는지 적으세요(동작을 나타내는 동사로, "나타난다"는 해당하지 않습니다). 위의 레이아웃은 샷마다 바꿔 가며 사용하세요.',
    subject:
      '페이지가 아니라 피사체를 찍으세요. 피사체: {subject}. 이 피사체는 모든 샷에서 움직이고(이동, 회전, 기울기, 안착) 컷을 넘나들며 시선을 이끕니다. 샷의 절반 이상에서는 무언가가 돌아야 합니다.',
    subjects: {
      photo: '사진 속 실제 사물 하나를 오려 낸 이미지(배, 컵, 자전거)',
      painting: '물감으로 그린 사물 하나(배, 과일, 새)',
      drawing: '스스로 선을 그려 나가는 선화 사물 하나',
      print: '판화 블록이나 도장처럼 새긴 인쇄 모티프 하나(새, 열쇠, 해)',
      craft: '종이나 공예 사물 하나(오려 낸 종이 새, 접은 배, 바느질한 하트)',
      digital: '평면 벡터 사물 또는 픽토그램 하나',
      'art-movement': '그 사조 고유의 형태로 그린 사물 하나',
      'east-asian': '붓으로 그린 사물 하나(물고기, 나뭇가지, 달)',
      'world-folk': '민속 모티프 하나(새, 꽃, 인물)',
      design:
        '실제 물건처럼 움직이는 기하학적 사물 하나(원반과 손잡이: 들어 올려 기울였다가 내려놓는 프라이팬)',
      animation: '그 스타일로 그린 캐릭터 또는 소품 하나',
      genre: '그 장르를 상징하는 사물 하나',
      literature: '이야기 세계 속 사물 하나(책, 램프, 편지)',
      profession: '그 직업의 도구 또는 제품 하나',
      'world-contemporary': '그 문화의 거리와 화면에 나오는 사물 하나',
    },
  },
  check: {
    strongest:
      '가장 먼저 보여 줄 한 곳에만 이 스타일의 가장 강한 표현을 쓰세요. 본문과 작은 세부 요소는 단순하고 읽기 쉬워야 합니다.',
    share: '약 {pct} %',
    ratio: '글자 크기 단계: 각 단계는 바로 아래 단계의 {ratio}배입니다.',
    tiers: {
      display: '대형 제목',
      heading: '제목',
      label: '라벨',
      body: '본문',
    },
    cases: {
      upper: '모두 대문자',
      lower: '소문자',
      title: '제목식 대문자',
      sentence: '문장식 대문자',
      'small-caps': '작은 대문자',
    },
    tier: '{tier}: {case}, 자간 {tracking} em, 줄 높이 {leading}',
    title: '마치기 전에 확인할 사항',
    colours: '다음 색만 사용:',
    shares: '다음 색만 사용하고 각 색의 면적 비율을 대략 지키세요:',
    fonts: '다음 글꼴과 굵기만 사용: {fonts}.',
    pairs: '본문에는 다음 색 조합만 사용(4.5:1):',
    large: '제목과 큰 글자에는 명암 대비가 3:1 이상인 다음 조합도 사용할 수 있습니다:',
    pair: '{bg} 위에 {fg} ({ratio}:1)',
    buttons:
      '{bg} 위의 버튼 라벨: 4.5:1을 충족하는 색이 없습니다. 가장 대비가 높은 {fg}({ratio}:1)를 사용하고 글자를 크고 굵게 표시하세요.',
    avoid: '다음은 사용 금지',
    preview:
      '결과를 미리 보거나 렌더링할 수 있다면 직접 확인하고 이 목록의 규칙에 어긋나는 부분을 고치세요.',
  },
  never: {
    items: {
      colour: '색 구성',
      fonts: '글꼴 조합',
      layout: '레이아웃',
      motion: '모션',
      texture: '질감',
      ornaments: '장식',
      charts: '차트 스타일',
    },
    hues: '이 색상 계열의 주색 또는 강조색: {hues}',
    hue: {
      red: '빨강',
      orange: '주황',
      yellow: '노랑',
      green: '초록',
      cyan: '시안',
      blue: '파랑',
      purple: '보라',
      pink: '분홍',
    },
    flags: {
      gradient: '그라데이션 채우기',
      shadow: '모든 종류의 그림자',
      'soft-shadow': '경계가 흐릿하고 부드러운 그림자(경계가 선명한 오프셋 그림자는 허용)',
      glow: '광채 효과',
    },
    rounded: '둥근 모서리',
    radius: '짧은 변 길이의 {pct} %를 넘겨 둥글린 모서리',
  },
}
