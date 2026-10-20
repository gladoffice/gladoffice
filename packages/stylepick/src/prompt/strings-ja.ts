// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Japanese (docs/spec/stylepick.md 8.1). */
import type { PromptKind, PromptStrings } from './style-prompt'

const KIND_JA: Record<PromptKind, string> = {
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
  subject:
    '各画像のプロンプトはこのテンプレートに従い、`{subject}`を、必ず描く要素をすべて挙げた平易な1文に置き換えてください。例：「Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.」画像には文字、ロゴ、顔を含めないでください。',
}
