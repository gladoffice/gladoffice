// SPDX-License-Identifier: Apache-2.0
/** Fixed text the design compiler writes into STYLE.md and DESIGN.md, in every language. */
import type { PromptLang, PromptOnlyLang } from './i18n'

interface CompilerStrings {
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
      'Crea las imágenes con el medio y la técnica propios de este estilo. Usa fotografías solo si el estilo es fotográfico. Vender algo nunca justifica recurrir al realismo.',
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
      '画像は、そのスタイル固有の媒体と技法で作る。写真を使うのは写真を主体とするスタイルに限る。何かを売るためであっても写実表現に寄せない。',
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
      '이미지는 이 스타일 고유의 매체와 기법으로 만드세요. 사진은 사진 중심 스타일에서만 쓰세요. 무언가를 판매한다는 이유로 사실적인 표현으로 바꾸지 마세요.',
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
      'Pictures here are made the way this style makes them, in its own medium and by its own technique. A photograph appears only if the style is a photographic one; selling something never justifies a turn toward realism.',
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
      '这里的图片都按选定风格的媒介和技法来做。只有摄影风格可以用照片，别因为要卖东西就转向写实。',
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
      'Réalisez les images avec le médium et la technique propres au style choisi. Réservez la photo aux styles photographiques. Le fait de vendre quelque chose ne justifie jamais un recours au réalisme.',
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

/**
 * The showcase motion's enter line in the prompt-only languages (the others use MOTION_CSS's);
 * the bans, the SVG check and the excluded list of every language live in data/bans.json.
 */
export const PROMPT_ONLY_RULES: Record<PromptOnlyLang, { showcaseEnter: string }> = {
  es: {
    showcaseEnter: 'Un único elemento distintivo; en el resto, solo cambios de opacidad',
  },
  ja: {
    showcaseEnter: '特徴となる要素は1つにし、それ以外は不透明度の変化だけにしてください',
  },
  ko: {
    showcaseEnter: '대표 요소는 하나만 두고, 나머지에는 불투명도 변화만 쓰세요',
  },
}
