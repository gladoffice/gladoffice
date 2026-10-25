// SPDX-License-Identifier: Apache-2.0
/** Fixed text the design compiler writes into STYLE.md and DESIGN.md, in every language. */
import type { PromptLang, PromptOnlyLang } from './i18n'

export interface CompilerStrings {
  title: string
  sections: {
    direction: string
    temperament: string
    imagery: string
    color: string
    type: string
    layout: string
    components: string
    motion: string
    copy: string
    industry: string
    baseline: string
    bans: string
    refs: string
    free: string
    note: string
    stack: string
  }
  chosenByUser: string
  accent: (name: string) => string
  accentLead: string
  mediumRule: string
  svgAllowed: string
  svgDefault: string
  imagePrompt: string
  defaultMode: (mode: 'light' | 'dark') => string
  lightSet: string
  darkSet: string
  roleNames: Record<'ground' | 'panel' | 'ink' | 'ink2' | 'accent' | 'accent2', string>
  tableHead: [string, string, string, string]
  contrastHead: [string, string, string]
  limitedRoles: string
  finishes: string
  semantic: string
  semanticNames: Record<'success' | 'warning' | 'error' | 'info', string>
  charts: string
  categorical: string
  sequential: string
  diverging: string
  cvdOk: string
  cvdWarn: (kind: string, pairs: string) => string
  cvdNames: Record<'protan' | 'deutan' | 'tritan', string>
  families: string
  display: string
  body: string
  mono: string
  cjk: string
  scale: (ratio: number) => string
  secondaryVoice: (name: string) => string
  spacing: string
  dials: (v: number, d: number, e: number) => string
  signature: (name: string, card: string) => string
  showcaseCard: string
  recipes: string
  reducedMotion: string
  industryLead: string
  must: string
  defaults: string
  defaultsLead: string
  excluded: string
  colorBanNote: string
  refsLead: string
  freeLead: (dims: string) => string
  noNote: string
  dimNames: Record<string, string>
  stackLead: string
  nothingChosen: string
  mix: (a: string, b: string) => string
  poles: (x: string) => string
  layoutDensity: (layout: string, density: string) => string
  /** Ends a bold lead-in name; separates sentences. */
  stop: string
  space: string
  avoidLabel: string
  score: (v: string) => string
  join: string
  clauseJoin: string
  end: string
}

export const STRINGS: Record<PromptLang, CompilerStrings> = {
  es: {
    title: 'Estilo visual',
    sections: {
      direction: 'Dirección',
      temperament: 'Carácter',
      imagery: 'Imágenes e ilustración',
      color: 'Color',
      type: 'Tipografía',
      layout: 'Composición y espaciado',
      components: 'Componentes y materiales',
      motion: 'Movimiento',
      copy: 'Tono de los textos',
      industry: 'Convenciones del sector',
      baseline: 'Reglas básicas',
      bans: 'No uses',
      refs: 'Imágenes de referencia',
      free: 'A tu criterio',
      note: 'En palabras del usuario',
      stack: 'Stack tecnológico',
    },
    chosenByUser:
      'El usuario ha elegido este estilo. No elijas otro universo visual ni lo adaptes a tus propios gustos.',
    accent: (name) => `Estilo de acento: ${name}`,
    accentLead: 'Toma del estilo de acento únicamente lo siguiente:',
    mediumRule:
      'Las imágenes deben usar el medio y la técnica del estilo elegido. Usa fotografías solo si el propio estilo es fotográfico; no recurras a imágenes realistas y corporativas porque el proyecto sea comercial.',
    svgAllowed:
      'Este estilo admite ilustraciones SVG, pero cada una debe superar esta comprobación:',
    svgDefault:
      'No dibujes ilustraciones en SVG; usa imágenes de mapa de bits con el estilo elegido.',
    imagePrompt: 'Plantilla de prompt para imágenes (sustituye {subject}):',
    defaultMode: (mode) =>
      `Modo predeterminado: ${mode === 'light' ? 'claro' : 'oscuro'}. Entrega ambas variantes.`,
    lightSet: 'Claro',
    darkSet: 'Oscuro',
    roleNames: {
      ground: 'Fondo',
      panel: 'Panel',
      ink: 'Texto',
      ink2: 'Texto secundario',
      accent: 'Acento',
      accent2: 'Segundo acento',
    },
    tableHead: ['Función', 'Hex', 'OKLCH', 'Uso'],
    contrastHead: ['Par', 'Claro', 'Oscuro'],
    limitedRoles:
      'Funciones de las tintas: la principal lleva las ilustraciones y los títulos; la segunda solo señala fechas, notas o un objeto elegido. El papel siempre debe quedar visible; usa multiply en las superposiciones.',
    finishes: 'Acabado',
    semantic: 'Colores de estado',
    semanticNames: {
      success: 'Éxito',
      warning: 'Advertencia',
      error: 'Error',
      info: 'Información',
    },
    charts: 'Colores de gráficos',
    categorical: 'Categóricos',
    sequential: 'Secuenciales',
    diverging: 'Divergentes',
    cvdOk:
      'Comprobación de visión del color: los colores categóricos adyacentes se distinguen con protanopía, deuteranopía y tritanopía.',
    cvdWarn: (kind, pairs) =>
      `Comprobación de visión del color: con ${kind}, los colores categóricos ${pairs} se parecen demasiado; añade etiquetas o patrones.`,
    cvdNames: { protan: 'protanopía', deutan: 'deuteranopía', tritan: 'tritanopía' },
    families: 'Familias',
    display: 'Titulares',
    body: 'Texto',
    mono: 'Solo código y datos',
    cjk: 'Combinación para chino',
    scale: (r) => `Escala tipográfica (base de 16 px, razón ${String(r).replace('.', ',')}):`,
    secondaryVoice: (name) => `Puedes añadir un toque de ${name} en un único papel secundario.`,
    spacing: 'Escala de espaciado (px):',
    dials: (v, d, e) =>
      `Ajustes: variación ${v}/10, densidad ${d}/10, energía ${e}/10. Usa estos valores; no los vuelvas a deducir.`,
    signature: (name, card) =>
      `Técnica distintiva: ${name}. Tarjeta: https://byeskills.com/design/${card}`,
    showcaseCard:
      'Método completo para una página de presentación: https://byeskills.com/design/showcase-site',
    recipes: 'Efectos sugeridos:',
    reducedMotion:
      'Con prefers-reduced-motion, conserva solo los cambios de opacidad; convierte el elemento distintivo en una composición estática cuidada.',
    industryLead:
      'Conoce primero las convenciones; después decide cuáles conservar y cuáles romper.',
    must: 'Obligatorio',
    defaults: 'Por defecto',
    defaultsLead:
      'Si alguna de estas reglas entra en conflicto con el estilo elegido arriba, prevalece el estilo elegido.',
    excluded: 'Nunca, sea cual sea el estilo:',
    colorBanNote: '(no se aplica a los colores elegidos arriba)',
    refsLead:
      'Usa las imágenes de referencia solo para entender la técnica, la textura y el color. No copies lo que representan (la tetera, la cabaña, etc.).',
    freeLead: (dims) =>
      `El usuario no ha indicado preferencias para: ${dims}. Decide según el proyecto, manteniendo la coherencia con todo lo anterior.`,
    noNote: 'Sin añadidos.',
    dimNames: {
      style: 'estilo',
      scheme: 'esquema de color',
      tone: 'tonalidad',
      hue: 'matiz',
      voice: 'carácter tipográfico',
      layout: 'composición',
      shape: 'forma',
      motion: 'movimiento',
      signature: 'técnica distintiva',
    },
    stackLead: 'Implementa con este stack:',
    nothingChosen: 'sin elegir',
    mix: (a, b) => `${a}, con un toque de ${b}`,
    poles: (x) => `en conjunto, ${x}`,
    layoutDensity: (l, d) => `composición ${l}, densidad ${d.toLowerCase()}`,
    stop: '.',
    space: ' ',
    avoidLabel: 'Evita: ',
    score: (v) => ` (${v}): `,
    join: '; ',
    clauseJoin: ', ',
    end: '.',
  },
  ja: {
    title: 'ビジュアルスタイル',
    sections: {
      direction: '方向性',
      temperament: '雰囲気',
      imagery: '画像とイラスト',
      color: '配色',
      type: 'タイポグラフィ',
      layout: 'レイアウトと余白',
      components: 'コンポーネントと質感',
      motion: 'モーション',
      copy: '文章の語り口',
      industry: '業界の慣例',
      baseline: '基本ルール',
      bans: '使わないもの',
      refs: '参考画像',
      free: '任せられた項目',
      note: 'ユーザーの言葉',
      stack: '技術スタック',
    },
    chosenByUser:
      'このスタイルはユーザー自身が選んだものです。別のビジュアルの世界観を選んだり、自分の好みに合わせて書き換えたりしないでください。',
    accent: (name) => `アクセントのスタイル：${name}`,
    accentLead: 'アクセントのスタイルから取り入れるのは、次の要素だけにしてください：',
    mediumRule:
      '画像には必ず選択したスタイルの媒体と技法を使ってください。写真を使うのは、そのスタイル自体が写真の場合だけです。商用プロジェクトだからといって、写実的で企業向けの画像に寄せないでください。',
    svgAllowed:
      'このスタイルではSVGイラストを使えますが、すべてのSVGが次の確認項目を満たす必要があります：',
    svgDefault: 'SVGでイラストを描かず、選択したスタイルのラスター画像を使ってください。',
    imagePrompt: '画像生成プロンプトのテンプレート（{subject}を置き換えてください）：',
    defaultMode: (mode) =>
      `デフォルトのモード：${mode === 'light' ? 'ライト' : 'ダーク'}。両方を実装してください。`,
    lightSet: 'ライト',
    darkSet: 'ダーク',
    roleNames: {
      ground: '背景',
      panel: 'パネル',
      ink: '本文',
      ink2: '補助テキスト',
      accent: 'アクセント',
      accent2: '第2アクセント',
    },
    tableHead: ['役割', 'Hex', 'OKLCH', '用途'],
    contrastHead: ['組み合わせ', 'ライト', 'ダーク'],
    limitedRoles:
      'インクの役割：主インクはイラストと見出しに使い、第2インクは日付、注釈、または選んだ1つの対象だけに使ってください。紙の色を常に見せ、重なりにはmultiplyを使ってください。',
    finishes: '仕上げ',
    semantic: '状態を示す色',
    semanticNames: { success: '成功', warning: '警告', error: 'エラー', info: '情報' },
    charts: 'グラフの配色',
    categorical: 'カテゴリ別',
    sequential: '連続',
    diverging: '発散',
    cvdOk: '色覚の確認：隣り合うカテゴリ色は、1型、2型、3型の色覚でも区別できます。',
    cvdWarn: (kind, pairs) =>
      `色覚の確認：${kind}ではカテゴリ色${pairs}が似すぎています。ラベルやパターンを加えてください。`,
    cvdNames: { protan: '1型色覚', deutan: '2型色覚', tritan: '3型色覚' },
    families: 'フォントファミリー',
    display: '見出し',
    body: '本文',
    mono: 'コードとデータ専用',
    cjk: '中国語の組み合わせ',
    scale: (r) => `文字サイズのスケール（基準16px、比率${r}）：`,
    secondaryVoice: (name) =>
      `補助的な役割の1か所に、${name}の要素を少し取り入れてもかまいません。`,
    spacing: '余白の段階（px）：',
    dials: (v, d, e) =>
      `調整値：変化度${v}/10、密度${d}/10、エネルギー${e}/10。この値をそのまま使い、再推定しないでください。`,
    signature: (name, card) =>
      `特徴となる技法：${name}。カード：https://byeskills.com/design/${card}`,
    showcaseCard:
      '見せ場のあるページを作るための全手順：https://byeskills.com/design/showcase-site',
    recipes: '推奨する効果：',
    reducedMotion:
      'prefers-reduced-motionが有効な場合は、不透明度の変化だけを残してください。特徴となる要素は、意図して構成した静止画にしてください。',
    industryLead: 'まず慣例を理解し、そのうえで何を残し、何を崩すか決めてください。',
    must: '必須',
    defaults: 'デフォルト',
    defaultsLead: '上で選択したスタイルと競合する場合は、選択したスタイルを優先してください。',
    excluded: 'どのスタイルでも、次のものは決して使わないでください：',
    colorBanNote: '（上で選択した色には適用しません）',
    refsLead:
      '参考画像は技法、質感、配色を理解するためだけに使ってください。描かれている題材（ティーポット、小屋など）はそのまま使わないでください。',
    freeLead: (dims) =>
      `ユーザーが好みを指定していない項目：${dims}。上記の内容と整合するよう、プロジェクトに合わせて決めてください。`,
    noNote: '追加はありません。',
    dimNames: {
      style: 'スタイル',
      scheme: '配色構成',
      tone: '色調',
      hue: '色相',
      voice: '書体の雰囲気',
      layout: 'レイアウト',
      shape: '形状',
      motion: 'モーション',
      signature: '特徴となる技法',
    },
    stackLead: '次の技術スタックで実装してください：',
    nothingChosen: '未選択',
    mix: (a, b) => `${a}を主に、${b}を少し取り入れる`,
    poles: (x) => `全体として${x}`,
    layoutDensity: (l, d) => `レイアウトは${l}、密度は${d}`,
    stop: '。',
    space: '',
    avoidLabel: '避けること：',
    score: (v) => `（${v}）：`,
    join: '；',
    clauseJoin: '、',
    end: '。',
  },
  ko: {
    title: '시각 스타일',
    sections: {
      direction: '방향',
      temperament: '분위기',
      imagery: '이미지와 일러스트',
      color: '배색',
      type: '타이포그래피',
      layout: '레이아웃과 간격',
      components: '컴포넌트와 재질',
      motion: '모션',
      copy: '글의 어조',
      industry: '업계 관행',
      baseline: '기본 규칙',
      bans: '사용하지 않을 요소',
      refs: '참고 이미지',
      free: '맡겨진 항목',
      note: '사용자가 덧붙인 말',
      stack: '기술 스택',
    },
    chosenByUser:
      '사용자가 직접 고른 스타일이에요. 다른 시각적 세계를 선택하거나 자신의 취향에 맞게 바꾸지 마세요.',
    accent: (name) => `포인트 스타일: ${name}`,
    accentLead: '포인트 스타일에서는 다음 요소만 가져오세요:',
    mediumRule:
      '이미지에는 반드시 선택한 스타일의 매체와 기법을 사용하세요. 스타일 자체가 사진일 때만 사진을 쓰세요. 상업 프로젝트라는 이유로 사실적이거나 기업 홍보물 같은 이미지로 바꾸지 마세요.',
    svgAllowed: '이 스타일에는 SVG 일러스트를 쓸 수 있지만, 모든 SVG가 다음 검사를 통과해야 해요:',
    svgDefault: 'SVG로 일러스트를 그리지 말고, 선택한 스타일의 래스터 이미지를 사용하세요.',
    imagePrompt: '이미지 프롬프트 템플릿 ({subject}를 바꾸세요):',
    defaultMode: (mode) =>
      `기본 모드: ${mode === 'light' ? '라이트' : '다크'}. 두 가지 모두 구현하세요.`,
    lightSet: '라이트',
    darkSet: '다크',
    roleNames: {
      ground: '배경',
      panel: '패널',
      ink: '본문',
      ink2: '보조 텍스트',
      accent: '강조색',
      accent2: '두 번째 강조색',
    },
    tableHead: ['역할', 'Hex', 'OKLCH', '용도'],
    contrastHead: ['조합', '라이트', '다크'],
    limitedRoles:
      '잉크의 역할: 주 잉크는 일러스트와 제목에 쓰고, 두 번째 잉크는 날짜, 주석 또는 선택한 대상 하나에만 쓰세요. 종이색을 항상 드러내고, 겹치는 곳에는 multiply를 사용하세요.',
    finishes: '마감',
    semantic: '상태 색상',
    semanticNames: { success: '성공', warning: '경고', error: '오류', info: '정보' },
    charts: '차트 색상',
    categorical: '범주형',
    sequential: '순차형',
    diverging: '발산형',
    cvdOk: '색각 검사: 인접한 범주 색상은 적색맹, 녹색맹, 청색맹에서도 구분돼요.',
    cvdWarn: (kind, pairs) =>
      `색각 검사: ${kind}에서는 범주 색상 ${pairs}이 너무 비슷해요. 라벨이나 패턴을 추가하세요.`,
    cvdNames: { protan: '적색맹', deutan: '녹색맹', tritan: '청색맹' },
    families: '글꼴 모음',
    display: '제목',
    body: '본문',
    mono: '코드와 데이터 전용',
    cjk: '중국어 조합',
    scale: (r) => `글자 크기 단계 (기준 16 px, 비율 ${r}):`,
    secondaryVoice: (name) => `보조 역할 한 곳에 ${name}의 느낌을 조금 넣어도 돼요.`,
    spacing: '간격 단계 (px):',
    dials: (v, d, e) =>
      `조절값: 변화 ${v}/10, 밀도 ${d}/10, 에너지 ${e}/10. 이 값을 그대로 쓰고 다시 추정하지 마세요.`,
    signature: (name, card) => `대표 기법: ${name}. 카드: https://byeskills.com/design/${card}`,
    showcaseCard: '쇼케이스 페이지의 전체 제작 방법: https://byeskills.com/design/showcase-site',
    recipes: '추천 효과:',
    reducedMotion:
      'prefers-reduced-motion에서는 불투명도 변화만 남기세요. 대표 요소는 의도적으로 구성한 정지 화면으로 바꾸세요.',
    industryLead: '먼저 관행을 이해한 뒤 무엇을 유지하고 무엇을 깰지 결정하세요.',
    must: '필수',
    defaults: '기본값',
    defaultsLead: '위에서 선택한 스타일과 충돌하면 선택한 스타일을 우선하세요.',
    excluded: '어떤 스타일에서도 절대 사용하지 마세요:',
    colorBanNote: '(위에서 선택한 색상에는 적용하지 않아요)',
    refsLead:
      '참고 이미지는 기법, 질감, 배색을 이해하는 데만 쓰세요. 이미지의 소재 (찻주전자, 작은 집 등)를 그대로 가져오지 마세요.',
    freeLead: (dims) =>
      `사용자가 선호를 지정하지 않은 항목: ${dims}. 위의 모든 내용과 일관되게, 프로젝트에 맞춰 결정하세요.`,
    noNote: '추가한 내용이 없어요.',
    dimNames: {
      style: '스타일',
      scheme: '배색 구조',
      tone: '색조',
      hue: '색상',
      voice: '글꼴 분위기',
      layout: '레이아웃',
      shape: '형태',
      motion: '모션',
      signature: '대표 기법',
    },
    stackLead: '다음 기술 스택으로 구현하세요:',
    nothingChosen: '선택하지 않음',
    mix: (a, b) => `${a}에 ${b}의 느낌을 조금 더하기`,
    poles: (x) => `전체적으로 ${x}`,
    layoutDensity: (l, d) => `${l} 레이아웃, ${d} 밀도`,
    stop: '.',
    space: ' ',
    avoidLabel: '피할 요소: ',
    score: (v) => ` (${v}): `,
    join: '; ',
    clauseJoin: ', ',
    end: '.',
  },
  en: {
    title: 'Visual style',
    sections: {
      direction: 'Direction',
      temperament: 'Temperament',
      imagery: 'Imagery and illustration',
      color: 'Colour',
      type: 'Typography',
      layout: 'Layout and spacing',
      components: 'Components and materials',
      motion: 'Motion',
      copy: 'Copy voice',
      industry: 'Industry conventions',
      baseline: 'Baseline rules',
      bans: 'Do not use',
      refs: 'Reference images',
      free: 'Left to you',
      note: 'In the user’s words',
      stack: 'Stack',
    },
    chosenByUser:
      'The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.',
    accent: (name) => `Accent style: ${name}`,
    accentLead: 'Borrow only this from the accent style:',
    mediumRule:
      'Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.',
    svgAllowed: 'This style may use SVG illustration, but every SVG must pass this check:',
    svgDefault: 'Do not draw illustrations in SVG; use raster images in the chosen style.',
    imagePrompt: 'Image prompt template (replace {subject}):',
    defaultMode: (mode) => `Default mode: ${mode === 'light' ? 'light' : 'dark'}. Ship both sets.`,
    lightSet: 'Light',
    darkSet: 'Dark',
    roleNames: {
      ground: 'Ground',
      panel: 'Panel',
      ink: 'Text',
      ink2: 'Secondary text',
      accent: 'Accent',
      accent2: 'Second accent',
    },
    tableHead: ['Role', 'Hex', 'OKLCH', 'Use'],
    contrastHead: ['Pair', 'Light', 'Dark'],
    limitedRoles:
      'Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.',
    finishes: 'Finish',
    semantic: 'Status colours',
    semanticNames: { success: 'Success', warning: 'Warning', error: 'Error', info: 'Info' },
    charts: 'Chart colours',
    categorical: 'Categorical',
    sequential: 'Sequential',
    diverging: 'Diverging',
    cvdOk:
      'Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.',
    cvdWarn: (kind, pairs) =>
      `Colour-vision check: for ${kind}, categorical colours ${pairs} are too close; add labels or patterns.`,
    cvdNames: { protan: 'protanopia', deutan: 'deuteranopia', tritan: 'tritanopia' },
    families: 'Families',
    display: 'Display',
    body: 'Body',
    mono: 'Code and data only',
    cjk: 'Chinese pairing',
    scale: (r) => `Type scale (base 16 px, ratio ${r}):`,
    secondaryVoice: (name) => `A little of ${name} may appear in one supporting role.`,
    spacing: 'Spacing steps (px):',
    dials: (v, d, e) =>
      `Dials: variance ${v}/10, density ${d}/10, energy ${e}/10. Use these values; do not re-derive them.`,
    signature: (name, card) =>
      `Signature technique: ${name}. Card: https://byeskills.com/design/${card}`,
    showcaseCard: 'Full method for a showcase page: https://byeskills.com/design/showcase-site',
    recipes: 'Suggested effects:',
    reducedMotion:
      'Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.',
    industryLead: 'Know the convention first, then decide what to keep and what to break.',
    must: 'Must',
    defaults: 'Defaults',
    defaultsLead: 'Where any of these conflict with the style chosen above, the chosen style wins.',
    excluded: 'Never, whatever the style:',
    colorBanNote: '(does not apply to the colours chosen above)',
    refsLead:
      'Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).',
    freeLead: (dims) =>
      `The user had no preference for: ${dims}. Decide these for the project, consistent with everything above.`,
    noNote: 'Nothing added.',
    dimNames: {
      style: 'style',
      scheme: 'colour scheme',
      tone: 'tone',
      hue: 'hue',
      voice: 'type voice',
      layout: 'layout',
      shape: 'shape',
      motion: 'motion',
      signature: 'signature technique',
    },
    stackLead: 'Build with this stack:',
    nothingChosen: 'not chosen',
    mix: (a, b) => `${a}, with a little ${b}`,
    poles: (x) => `overall ${x}`,
    layoutDensity: (l, d) => `${l} layout, ${d.toLowerCase()} density`,
    stop: '.',
    space: ' ',
    avoidLabel: 'Avoid: ',
    score: (v) => ` (${v}): `,
    join: '; ',
    clauseJoin: ', ',
    end: '.',
  },
  zh: {
    title: '视觉风格',
    sections: {
      direction: '方向',
      temperament: '气质',
      imagery: '图像与插画',
      color: '配色',
      type: '字体',
      layout: '版式与间距',
      components: '组件与材质',
      motion: '动效',
      copy: '文案口吻',
      industry: '行业惯例',
      baseline: '通用底线',
      bans: '禁止事项',
      refs: '参考图',
      free: '自由项',
      note: '用户补充',
      stack: '技术栈',
    },
    chosenByUser: '以上风格由用户亲自选定，不要另选视觉世界，也不要用自己的偏好改写。',
    accent: (name) => `点缀风格：${name}`,
    accentLead: '从点缀风格只借用这些：',
    mediumRule:
      '图像必须使用所选风格的媒介和画法。只有风格本身是摄影时才用照片；不要因为是商业项目就转向写实、职业感的图像。',
    svgAllowed: '这个风格可以用 SVG 插图，但每张 SVG 都必须通过下面的检查：',
    svgDefault: '不要用 SVG 画插图，改用所选风格的位图图像。',
    imagePrompt: '生图提示词模板（把 {subject} 换成题材）：',
    defaultMode: (mode) => `默认模式：${mode === 'light' ? '浅色' : '深色'}。两套都要做。`,
    lightSet: '浅色',
    darkSet: '深色',
    roleNames: {
      ground: '底色',
      panel: '面板',
      ink: '正文',
      ink2: '次要文字',
      accent: '主色',
      accent2: '副色',
    },
    tableHead: ['角色', 'HEX', 'OKLCH', '用途'],
    contrastHead: ['组合', '浅色', '深色'],
    limitedRoles:
      '墨的职责：主墨承担插图和标题，副墨只用于日期、标注或一个被选中的物件。始终露出纸色，叠印处用 multiply。',
    finishes: '质感',
    semantic: '状态色',
    semanticNames: { success: '成功', warning: '警告', error: '错误', info: '信息' },
    charts: '图表配色',
    categorical: '分类',
    sequential: '顺序',
    diverging: '发散',
    cvdOk: '色弱检查：相邻的分类色在红色盲、绿色盲、蓝色盲模拟下都能区分。',
    cvdWarn: (kind, pairs) =>
      `色弱检查：在${kind}模拟下，分类色 ${pairs} 太接近，请加标签或图案区分。`,
    cvdNames: { protan: '红色盲', deutan: '绿色盲', tritan: '蓝色盲' },
    families: '字体家族',
    display: '展示',
    body: '正文',
    mono: '只用于代码和数据',
    cjk: '中文搭配',
    scale: (r) => `字号阶梯（基准 16 px，比例 ${r}）：`,
    secondaryVoice: (name) => `可以在一个辅助角色上带一点${name}。`,
    spacing: '间距阶梯（px）：',
    dials: (v, d, e) =>
      `调节项：变化度 ${v}/10，密度 ${d}/10，能量 ${e}/10。直接用这些值，不要重新推断。`,
    signature: (name, card) => `招牌技法：${name}。卡片：https://byeskills.com/zh/design/${card}`,
    showcaseCard: '展示级网站的完整做法：https://byeskills.com/zh/design/showcase-site',
    recipes: '推荐效果：',
    reducedMotion: '开启减少动态效果时只保留透明度变化；招牌元素改为设计过的静态画面。',
    industryLead: '先知道惯例，再决定哪些保留、哪些打破。',
    must: '必须',
    defaults: '默认倾向',
    defaultsLead: '与上面所选风格冲突时，一律以所选风格为准。',
    excluded: '无论什么风格都不做：',
    colorBanNote: '（不适用于上面选定的颜色）',
    refsLead: '参考图只用于理解画法、质感和用色，不要照搬其中的题材（茶壶、小屋等）。',
    freeLead: (dims) => `用户对这些没有偏好：${dims}。由你按项目决定，但要和以上保持一致。`,
    noNote: '无。',
    dimNames: {
      style: '风格',
      scheme: '配色结构',
      tone: '色调',
      hue: '色相',
      voice: '字体声音',
      layout: '版式',
      shape: '形状',
      motion: '动效',
      signature: '招牌技法',
    },
    stackLead: '用这个技术栈实现：',
    nothingChosen: '未选',
    mix: (a, b) => `以${a}为主，可以带一点${b}`,
    poles: (x) => `整体${x}`,
    layoutDensity: (l, d) => `${l}版式、${d}密度`,
    stop: '。',
    space: '',
    avoidLabel: '避免：',
    score: (v) => `（${v}）：`,
    join: '；',
    clauseJoin: '、',
    end: '。',
  },
  fr: {
    title: 'Style visuel',
    sections: {
      direction: 'Direction',
      temperament: 'Tempérament',
      imagery: 'Images et illustration',
      color: 'Couleur',
      type: 'Typographie',
      layout: 'Mise en page et espacements',
      components: 'Composants et matières',
      motion: 'Animation',
      copy: 'Ton des textes',
      industry: 'Codes du secteur',
      baseline: 'Règles de base',
      bans: 'À ne pas faire',
      refs: 'Images de référence',
      free: 'À votre choix',
      note: 'Avec les mots de l’utilisateur',
      stack: 'Stack technique',
    },
    chosenByUser:
      'L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.',
    accent: (name) => `Style d’appoint : ${name}`,
    accentLead: 'N’empruntez au style d’appoint que ceci\u00a0:',
    mediumRule:
      'Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.',
    svgAllowed:
      'Ce style peut utiliser des illustrations SVG, mais chaque SVG doit passer ce contrôle :',
    svgDefault:
      'Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.',
    imagePrompt: 'Modèle de prompt d’image (remplacez {subject}) :',
    defaultMode: (mode) =>
      `Mode par défaut : ${mode === 'light' ? 'clair' : 'sombre'}. Livrez les deux jeux.`,
    lightSet: 'Clair',
    darkSet: 'Sombre',
    roleNames: {
      ground: 'Fond',
      panel: 'Panneau',
      ink: 'Texte',
      ink2: 'Texte secondaire',
      accent: 'Accent',
      accent2: 'Second accent',
    },
    tableHead: ['Rôle', 'Hex', 'OKLCH', 'Usage'],
    contrastHead: ['Paire', 'Clair', 'Sombre'],
    limitedRoles:
      'Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.',
    finishes: 'Finition',
    semantic: 'Couleurs d’état',
    semanticNames: {
      success: 'Succès',
      warning: 'Avertissement',
      error: 'Erreur',
      info: 'Information',
    },
    charts: 'Couleurs de graphiques',
    categorical: 'Catégorielles',
    sequential: 'Séquentielles',
    diverging: 'Divergentes',
    cvdOk:
      'Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.',
    cvdWarn: (kind, pairs) =>
      `Contrôle daltonisme : en ${kind}, les couleurs catégorielles ${pairs} sont trop proches ; ajoutez des étiquettes ou des motifs.`,
    cvdNames: { protan: 'protanopie', deutan: 'deutéranopie', tritan: 'tritanopie' },
    families: 'Familles',
    display: 'Titrage',
    body: 'Texte',
    mono: 'Code et données uniquement',
    cjk: 'Association chinoise',
    scale: (r) => `Échelle typographique (base 16 px, rapport ${r}) :`,
    secondaryVoice: (name) => `Une touche de ${name} peut apparaître dans un rôle secondaire.`,
    spacing: 'Paliers d’espacement (px) :',
    dials: (v, d, e) =>
      `Réglages : variation ${v}/10, densité ${d}/10, énergie ${e}/10. Utilisez ces valeurs sans les recalculer.`,
    signature: (name, card) =>
      `Technique signature : ${name}. Fiche : https://byeskills.com/fr/design/${card}`,
    showcaseCard:
      'Méthode complète pour une page vitrine : https://byeskills.com/fr/design/showcase-site',
    recipes: 'Effets suggérés :',
    reducedMotion:
      'Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.',
    industryLead:
      'Connaissez d’abord les codes, puis décidez ce que vous gardez et ce que vous cassez.',
    must: 'Obligatoire',
    defaults: 'Par défaut',
    defaultsLead: 'En cas de conflit avec le style choisi ci-dessus, le style choisi l’emporte.',
    excluded: 'Jamais, quel que soit le style :',
    colorBanNote: '(ne s’applique pas aux couleurs choisies ci-dessus)',
    refsLead:
      'Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).',
    freeLead: (dims) =>
      `L’utilisateur n’a pas de préférence pour : ${dims}. Décidez-en selon le projet, en cohérence avec tout ce qui précède.`,
    noNote: 'Rien d’ajouté.',
    dimNames: {
      style: 'style',
      scheme: 'structure de couleur',
      tone: 'tonalité',
      hue: 'teinte',
      voice: 'voix typographique',
      layout: 'mise en page',
      shape: 'forme',
      motion: 'animation',
      signature: 'technique signature',
    },
    stackLead: 'Réalisez-le avec cette stack :',
    nothingChosen: 'non choisi',
    mix: (a, b) => `${a}, avec une touche de ${b}`,
    poles: (x) => `dans l’ensemble ${x}`,
    layoutDensity: (l, d) => `${l} (mise en page), ${d} (densité)`,
    stop: '.',
    space: ' ',
    avoidLabel: 'À éviter\u00a0: ',
    score: (v) => ` (${v})\u00a0: `,
    join: ' ; ',
    clauseJoin: ', ',
    end: '.',
  },
}

/** Fixed compiler rules whose UI-language versions live in bans.json. */
export const PROMPT_ONLY_RULES: Record<
  PromptOnlyLang,
  {
    bans: Record<string, string>
    showcaseEnter: string
    svg: { mustRender: string; checks: string[]; onFail: string }
    excluded: string[]
  }
> = {
  es: {
    showcaseEnter: 'Un único elemento distintivo; en el resto, solo cambios de opacidad',
    bans: {
      eyebrow: 'Pequeñas etiquetas sobre los títulos, en mayúsculas y con letras espaciadas',
      'section-numbers':
        'Números de sección decorativos (01 —, 001 · Acerca de), salvo que el orden aporte información',
      'pagination-labels': 'Etiquetas de paginación (02 / 06) y sellos de versión (v2.0, BETA)',
      'dash-separators':
        'Rayas o semirrayas como separadores en textos en inglés; se permite la puntuación propia de otros idiomas, como —— en chino',
      'middle-dot-strips': 'Tiras de palabras separadas por puntos medios (A · B · C · D)',
      'decorative-dots':
        'Puntos de estado decorativos, miras o cuadrículas dibujadas solo para aparentar diseño',
      'rotated-side-text': 'Texto lateral girado en vertical y tiras de palabras decorativas',
      'photo-pills':
        'Etiquetas superpuestas a imágenes y créditos fotográficos falsos como decoración',
      'swatch-strips': 'Filas de bloques de color vacíos',
      'hard-offset-shadow': 'Sombras duras desplazadas, sin desenfoque',
      'side-stripe': 'Una franja gruesa de color en un lado de una tarjeta o un recuadro',
      'emoji-icons': 'Emoji o caracteres Unicode en lugar de iconos',
      'nested-cards': 'Tarjetas dentro de tarjetas',
      'icon-card-grid':
        'Tres o más tarjetas idénticas de icono + título + texto como estructura principal',
      'empty-grid-cells': 'Celdas vacías para completar una fila de la cuadrícula',
      'gradient-text': 'Texto con degradado',
      glow: 'Halos luminosos y anillos de color sin desplazamiento',
      'ai-purple': 'El degradado predeterminado de morado a azul',
      'cyan-neon-on-black': 'Cian o neón sobre un fondo casi negro',
      glassmorphism: 'Vidrio esmerilado como decoración',
      'pure-black': 'Un fondo negro puro #000000',
      'tasteful-ai-palette':
        'La supuesta «paleta de IA de buen gusto»: fondo crema o beige, serif de alto contraste y acentos terracota, latón o rojo sangre de buey',
      'reflex-fonts':
        'Tipografías de titulares elegidas por reflejo: Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins',
      'mono-costume': 'Tipografía monoespaciada como disfraz de lo «técnico»',
      'basic-shape-clipart':
        'Imágenes prediseñadas armadas con formas básicas que se hacen pasar por ilustraciones',
      'gradient-as-image':
        'Degradados, bloques de color o recuadros con iconos en lugar de imágenes',
      'fake-screenshots': 'Capturas falsas de productos construidas con rectángulos',
      'baked-text': 'Texto dibujado dentro de las imágenes',
      'real-brands-people':
        'Marcas reales, personas identificables o imitación de un artista vivo con nombre propio en las imágenes',
      'fake-claims':
        'Datos precisos y afirmaciones comerciales inventados (clientes, premios, resultados de rendimiento)',
      'asymmetry-first':
        'Da prioridad a la asimetría; centra solo manifiestos, invitaciones y certificados',
      'saturation-cap': 'Mantén la saturación por debajo de aproximadamente el 80 %',
      'one-dominant-move': 'Un solo gesto dominante por vista',
    },
    svg: {
      mustRender:
        'Renderiza cada ilustración SVG después de generarla y examínala a tamaño completo y a 300 px de ancho. Si no puedes ver el resultado renderizado, dibuja solo formas geométricas simples.',
      checks: [
        'Se reconoce de un vistazo, incluso a 300 px de ancho',
        'Contención: como máximo una ilustración principal y tres pequeñas por vista; no rellenes el espacio vacío con SVG',
        'Sin recargar: evita enjambres de formas diminutas, puntos decorativos dispersos y curvas sin sentido; por lo general, no superes 60 trazados y formas por ilustración',
        'Usa solo colores de la paleta actual, cinco como máximo',
        'Trazos coherentes: como máximo dos grosores por página, con extremos y uniones uniformes',
        'Formas limpias: sin agujeros, desajustes, superposiciones accidentales ni bordes cortados',
        'Encaja con el estilo elegido y el resto de la página; no parece una imagen prediseñada traída de otro sitio',
        'Por lo general, menos de 30 KB por archivo y sin mapas de bits incrustados',
      ],
      onFail:
        'Corrígela una vez y compruébala de nuevo. Si sigue sin cumplir, simplifica las formas, usa una ilustración de mapa de bits o elimínala. Nunca dejes un SVG de mala calidad.',
    },
    excluded: [
      'Imágenes vinculadas a rituales religiosos indígenas o conocimientos restringidos, como la pintura de puntos y los diseños sagrados aborígenes australianos, el tā moko maorí, las pinturas de arena y los atuendos ceremoniales de pueblos originarios de América, el nierika huichol; pinturas religiosas como los thangka',
      'Iconos religiosos como decoración: iconos, budas, deidades o escrituras. De la ornamentación de Dunhuang, bizantina y tailandesa, toma solo el color, la línea y el patrón, nunca figuras sagradas',
      'Símbolos de odio y militaristas: la esvástica y sus variantes, los rayos del Sol Naciente, la bandera confederada y las runas nórdicas apropiadas por extremistas',
      'Propaganda política: emblemas y lemas de partidos. Del constructivismo, el realismo socialista y los mosaicos soviéticos, toma solo la composición y el color',
      'El estilo personal de artistas vivos, personajes protegidos por derechos de autor y marcas reales. Nombra movimientos, épocas, regiones y técnicas, nunca personas',
    ],
  },
  ja: {
    showcaseEnter: '特徴となる要素は1つにし、それ以外は不透明度の変化だけにしてください',
    bans: {
      eyebrow: '見出しの上に置く、小さく字間を広げた全大文字のラベル',
      'section-numbers':
        '順序自体が情報となる場合を除く、装飾的なセクション番号（01 —、001 · 概要）',
      'pagination-labels': 'ページ番号のラベル（02 / 06）やバージョン表記（v2.0、BETA）',
      'dash-separators':
        '英語の文章で区切りに使うemダッシュやenダッシュ。他言語固有の句読点（中国語の——など）は使えます',
      'middle-dot-strips': '中黒で単語をつないだ帯（A · B · C · D）',
      'decorative-dots': '装飾的な状態表示の点や、デザインらしく見せるためだけの十字線やグリッド線',
      'rotated-side-text': '回転させて縦に置いたサイドテキストや装飾的な単語の帯',
      'photo-pills': '画像に重ねたカプセル型ラベルやタグ、装飾用の架空の写真クレジット',
      'swatch-strips': '中身のない色付きブロックの列',
      'hard-offset-shadow': 'ぼかしのない、位置をずらした硬い影',
      'side-stripe': 'カードや注目枠の片側に付ける太い色付きの縦線',
      'emoji-icons': 'アイコンの代わりに使う絵文字やUnicodeの字形',
      'nested-cards': 'カードの中に入れたカード',
      'icon-card-grid': 'アイコン＋見出し＋本文という同じ構成のカードを3枚以上並べた主構造',
      'empty-grid-cells': '行を埋めるためだけに残した空のグリッドセル',
      'gradient-text': 'グラデーション文字',
      glow: '発光する光輪や、位置のずれがない色付きのリング',
      'ai-purple': '定番の紫から青へのグラデーション',
      'cyan-neon-on-black': '黒に近い背景にシアンやネオン色を合わせる配色',
      glassmorphism: '装飾としてのすりガラス',
      'pure-black': '純黒#000000の背景',
      'tasteful-ai-palette':
        'いわゆる「センスのよいAI配色」：クリーム色やベージュの背景、高コントラストのセリフ体、テラコッタ色、真鍮色、暗い血赤色のアクセント',
      'reflex-fonts':
        '反射的に選ぶ見出し書体：Inter、Roboto、Fraunces、Playfair Display、Cormorant、Instrument Serif、Space Grotesk、DM Sans、Outfit、Plus Jakarta Sans、Syne、Montserrat、Poppins',
      'mono-costume': '「技術的」な印象を装うための等幅フォント',
      'basic-shape-clipart': '基本図形を組み合わせただけでイラストに見せかけたクリップアート',
      'gradient-as-image': '画像の代わりに使うグラデーション、色面、アイコンのタイル',
      'fake-screenshots': '長方形を組み合わせた架空の製品スクリーンショット',
      'baked-text': '画像に直接描き込んだ文字',
      'real-brands-people':
        '画像内の実在ブランド、個人を特定できる人物、名指しした存命アーティストの模倣',
      'fake-claims': '捏造した正確そうな数値や商業上の実績（顧客、受賞、ベンチマーク）',
      'asymmetry-first': '非対称を優先し、中央揃えは宣言、招待状、証書だけに使ってください',
      'saturation-cap': '彩度をおおむね80%未満に抑えてください',
      'one-dominant-move': '1つの画面で主役となる表現は1つにしてください',
    },
    svg: {
      mustRender:
        'すべてのSVGイラストを生成後にレンダリングし、原寸と幅300pxの両方で実際に見てください。レンダリング結果を見られない環境では、単純な幾何学図形だけを描いてください。',
      checks: [
        '幅300pxでも、何を描いたかひと目で分かること',
        '数を抑えること：1画面につき主イラストは最大1点、小さなイラストは最大3点とし、余白をSVGで埋めないこと',
        '細かすぎないこと：小さな図形の群れ、散らばった装飾点、無意味な曲線を使わず、1点あたりのパスと図形は通常合計60個以内にすること',
        '色は現在の配色からのみ選び、最大5色にすること',
        '線を統一すること：1ページの線幅は最大2種類とし、線端と結合部の処理をそろえること',
        '形状が整っていること：穴、位置ずれ、意図しない重なり、切れた輪郭がないこと',
        '選択したスタイルとページ全体に合い、別の場所から持ってきたクリップアートに見えないこと',
        '通常は1ファイル30KB未満とし、ビットマップを埋め込まないこと',
      ],
      onFail:
        '一度修正して再確認してください。それでも満たさない場合は、図形を減らして単純化するか、ラスターイラストに替えるか、削除してください。見栄えの悪いSVGは決して残さないでください。',
    },
    excluded: [
      '先住民族の宗教儀礼や公開が制限された知識に関わる図像：オーストラリア先住民のドットペインティングや聖なる図柄、マオリのtā moko、アメリカ先住民の砂絵や儀礼用装束、ウィチョルのnierikaなど。タンカなどの宗教画',
      '宗教的な聖像を装飾として使うこと：イコン、仏像、神像、経典など。敦煌、ビザンティン、タイの装飾からは色、線、模様だけを取り入れ、聖なる人物は描かないこと',
      '憎悪や軍国主義の象徴：ナチスの鉤十字とその変種、旭日旗の光線、南部連合旗、過激派に流用された北欧ルーン文字',
      '政治宣伝：政党の紋章やスローガン。構成主義、社会主義リアリズム、ソ連のモザイクからは構図と配色だけを取り入れること',
      '存命アーティスト個人の作風、著作権で保護されたキャラクター、実在のブランド。流派、時代、地域、技法を挙げ、人名は挙げないこと',
    ],
  },
  ko: {
    showcaseEnter: '대표 요소는 하나만 두고, 나머지에는 불투명도 변화만 쓰세요',
    bans: {
      eyebrow: '제목 위에 놓는 작고 자간이 넓은 전체 대문자 라벨',
      'section-numbers': '순서 자체가 정보인 경우를 제외한 장식용 섹션 번호 (01 —, 001 · 소개)',
      'pagination-labels': '페이지 번호 라벨 (02 / 06)과 버전 표시 (v2.0, BETA)',
      'dash-separators':
        '영어 문구에서 구분자로 쓰는 em 대시나 en 대시. 중국어의 ——처럼 다른 언어 고유의 문장부호는 써도 돼요',
      'middle-dot-strips': '가운뎃점으로 단어를 이은 띠 (A · B · C · D)',
      'decorative-dots': '장식용 상태 점과 디자인한 것처럼 보이려고 그린 십자선이나 격자선',
      'rotated-side-text': '세로로 회전한 측면 텍스트와 장식용 단어 띠',
      'photo-pills': '이미지 위에 얹은 캡슐형 라벨이나 태그, 장식용 가짜 사진 크레딧',
      'swatch-strips': '내용이 없는 색상 블록의 나열',
      'hard-offset-shadow': '블러 없이 어긋나게 배치한 딱딱한 그림자',
      'side-stripe': '카드나 강조 상자 한쪽에 붙인 굵은 색상 세로줄',
      'emoji-icons': '아이콘 대신 쓰는 이모지나 Unicode 글리프',
      'nested-cards': '카드 안에 넣은 카드',
      'icon-card-grid': '아이콘 + 제목 + 본문이 똑같은 카드 세 개 이상을 주 구조로 쓰는 방식',
      'empty-grid-cells': '행을 채우려고 남긴 빈 그리드 셀',
      'gradient-text': '그라데이션 텍스트',
      glow: '빛나는 후광과 위치 이동이 없는 색상 고리',
      'ai-purple': '기본값처럼 쓰는 보라색에서 파란색으로 이어지는 그라데이션',
      'cyan-neon-on-black': '검정에 가까운 배경 위의 시안이나 네온 색상',
      glassmorphism: '장식용 반투명 유리',
      'pure-black': '순수한 검정 #000000 배경',
      'tasteful-ai-palette':
        '이른바 ‘감각적인 AI 배색’: 크림색이나 베이지색 배경, 대비가 큰 세리프체, 테라코타·황동·짙은 핏빛 강조색',
      'reflex-fonts':
        '습관적으로 고르는 제목용 글꼴: Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins',
      'mono-costume': '‘기술적인’ 느낌을 내기 위한 장식용 고정폭 글꼴',
      'basic-shape-clipart': '기본 도형을 조합해 일러스트인 척하는 클립 아트',
      'gradient-as-image': '이미지 대신 쓰는 그라데이션, 색상 블록, 아이콘 타일',
      'fake-screenshots': '직사각형을 조합해 만든 가짜 제품 스크린샷',
      'baked-text': '이미지 안에 직접 그려 넣은 텍스트',
      'real-brands-people':
        '이미지 속 실제 브랜드, 신원을 알아볼 수 있는 인물, 이름을 특정한 생존 작가의 모방',
      'fake-claims': '지어낸 정밀한 수치와 상업적 주장 (고객, 수상, 벤치마크)',
      'asymmetry-first': '비대칭을 우선하고, 선언문·초대장·증서만 가운데 정렬하세요',
      'saturation-cap': '채도를 약 80% 아래로 유지하세요',
      'one-dominant-move': '한 화면에는 주도적인 표현을 하나만 두세요',
    },
    svg: {
      mustRender:
        '모든 SVG 일러스트를 생성한 뒤 렌더링하고, 원래 크기와 너비 300 px에서 직접 확인하세요. 렌더링 결과를 볼 수 없는 환경에서는 단순한 기하학 도형만 그리세요.',
      checks: [
        '너비 300 px에서도 무엇인지 한눈에 알아볼 수 있어야 해요',
        '수를 절제하세요. 화면마다 주 일러스트는 최대 하나, 작은 일러스트는 최대 세 개로 제한하고 빈 공간을 SVG로 채우지 마세요',
        '잘게 쪼개지 마세요. 작은 도형 무리, 흩어진 장식 점, 의미 없는 곡선을 피하고, 일러스트 하나의 경로와 도형 합계는 보통 60개를 넘기지 마세요',
        '색상은 현재 팔레트에서만 쓰고 최대 다섯 가지로 제한하세요',
        '선을 통일하세요. 페이지당 선 굵기는 최대 두 가지로 하고, 선 끝과 연결부의 처리를 맞추세요',
        '형태를 깔끔하게 만드세요. 구멍, 어긋남, 의도하지 않은 겹침, 잘린 가장자리가 없어야 해요',
        '선택한 스타일과 페이지의 다른 요소에 어울려야 해요. 다른 곳에서 가져온 클립 아트처럼 보이면 안 돼요',
        '파일은 보통 30 KB 미만으로 만들고 비트맵을 삽입하지 마세요',
      ],
      onFail:
        '한 번 수정하고 다시 확인하세요. 그래도 통과하지 못하면 도형 수를 줄여 단순화하거나, 래스터 일러스트로 바꾸거나, 삭제하세요. 보기 좋지 않은 SVG를 절대 남기지 마세요.',
    },
    excluded: [
      '원주민의 종교 의례나 제한된 지식과 관련된 도상: 호주 원주민의 점묘와 신성한 무늬, 마오리의 tā moko, 아메리카 원주민의 모래 그림과 의례 복식, 위촐의 nierika 등. 탕카 같은 종교화',
      '종교적 성상을 장식으로 쓰는 행위: 이콘, 불상, 신상, 경전. 둔황·비잔틴·태국 장식에서는 색, 선, 무늬만 가져오고 신성한 인물은 그리지 마세요',
      '혐오와 군국주의 상징: 나치 문양과 그 변형, 욱일기의 광선, 남부연합기, 극단주의자가 차용한 북유럽 룬 문자',
      '정치 선전: 정당의 상징과 구호. 구성주의, 사회주의 리얼리즘, 소련 모자이크에서는 구성과 배색만 가져오세요',
      '생존 작가 개인의 스타일, 저작권으로 보호되는 캐릭터, 실제 브랜드. 사조, 시대, 지역, 기법을 적고 사람 이름은 쓰지 마세요',
    ],
  },
}
