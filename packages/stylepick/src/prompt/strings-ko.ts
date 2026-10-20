// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Korean (docs/spec/stylepick.md 8.1). */
import type { PromptKind, PromptStrings } from './style-prompt'

const KIND_KO: Record<PromptKind, string> = {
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
  subject:
    '각 이미지 프롬프트는 이 템플릿에 따라 작성하되, `{subject}`를 반드시 등장해야 할 모든 요소를 나열한 쉬운 문장 하나로 바꾸세요. 예: "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." 이미지에는 텍스트, 로고, 얼굴을 넣지 마세요.',
}
