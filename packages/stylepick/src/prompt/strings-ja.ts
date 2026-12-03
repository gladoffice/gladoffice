// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Japanese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_JA: Record<PageKind, string> = {
  deck: 'プレゼンテーション',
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
    title: '{name} — デザインシステム',
    intro:
      'これはこのプロジェクトのデザインシステムです。プロジェクト内のすべての画面、ページ、ドキュメントはこのファイルに従います。ここにあるトークンとルールだけを使い、新しい色、フォント、サイズ、効果を独自に作らないでください。',
    colours: 'カラートークン',
    lightScheme: 'ライトテーマ',
    darkScheme: 'ダークテーマ',
    oneScheme: 'このスタイルのテーマは1つだけです。ダークモードでもこれらの色を保ってください。',
    tokens: {
      bg: 'ページの背景',
      surface: 'パネル、カード、入力欄',
      text: '本文と見出し',
      'text-muted': '補助的な文字',
      primary: 'メインカラー：主要ボタン、主要な図形、コントラストが足りる場所のリンク',
      secondary: '第2の色：小さめの領域に使用',
      accent: '第3の色：ごく小さなアクセントに使用',
      border: '罫線と枠線',
      'on-primary': 'メインカラーの上に置く文字とアイコン',
    },
    css: '必ずCSSカスタムプロパティとして使い、コンポーネント内に値を直接書かないでください：',
    pass: 'AA（4.5:1）を満たす文字の組み合わせです。文字はこの組み合わせでのみ使用してください：',
    pair: '{bg}上の{fg}：{ratio}:1',
    typography: 'タイポグラフィ',
    families: 'すべての文字に次のファミリーを使用してください：',
    scale:
      'タイプスケール：本文16pxを基準に、比率は{ratio}です。次のサイズだけを使用してください：',
    scaleHead: '| レベル | px | rem | トークン |',
    levels: {
      display: 'ディスプレイ',
      h1: '見出し1',
      h2: '見出し2',
      h3: '見出し3',
      h4: '見出し4',
      body: '本文',
      small: '小さな文字',
      caption: 'キャプション',
    },
    weights: 'ウェイト：見出し{heading}、本文{body}、強調{bold}。',
    accentWeight: '引用と強調：ウェイト{accent}。',
    leading: '行の高さ：見出し{heading}、本文{body}、中国語・日本語・韓国語の本文{cjk}。',
    space: '余白・形状・奥行き',
    spacing:
      '余白のスケール：基本ステップは{base}pxです。マージン、ギャップ、パディングはすべて、このステップのいずれかにしてください：',
    corners: '角丸：小{sm}、中{md}、大{lg}、完全な円形{full}。',
    pillCorners:
      'ボタン、入力欄、チップは完全な円形の角丸にし、カードとダイアログは大きい角丸にしてください。',
    border: '枠線：{border}。',
    noBorder: '枠線：なし。領域の区切りにはサーフェスの色と余白を使ってください。',
    shadows: 'シャドウ：浮き上がる要素には{one}、ダイアログとメニューには{two}。',
    noShadow: 'シャドウ：なし。奥行きは色と枠線だけで表現してください。',
    rules: '罫線：{name}（{detail}）。',
    surface: 'サーフェス：フラットな塗り。',
    glass:
      'サーフェス：ぼかした背景の上に置く半透明のパネル（`backdrop-filter: blur(16px)`）。枠線はハイライトとして使います。',
    texture:
      'テクスチャ：{texture}。ページの背景の上にのみ使い、小さな文字の下には絶対に置かないでください。',
    components: 'コンポーネント',
    componentsIntro:
      'すべてのコントロールを上記のトークンから組み立ててください。どのコントロールにも次の状態があります：',
    states: {
      hover: 'ホバー：{hover}。',
      active: 'アクティブ（押下中）：{active}。',
      focus: 'Focus-visible：{focus}。削除しないでください。',
      disabled: '無効：{disabled}。ホバー効果なし。',
      selected: '選択中：{selected}。',
    },
    parts: {
      primary: 'プライマリボタン',
      secondary: 'セカンダリボタン',
      ghost: 'ゴーストボタン',
      input: '入力欄とセレクト',
      card: 'カード',
      nav: 'ナビゲーションバー',
      chip: 'タグとチップ',
      link: 'リンク',
      table: '表',
      dialog: 'ダイアログ',
      icons: 'アイコン',
    },
    layout: 'レイアウトとレスポンシブ',
    patterns: '次のページパターンを使い、ページごとに切り替えてください：',
    grid: 'グリッド：12カラム、ガター{gutter}px。コンテンツの幅は最大{max}pxで、中央に配置します。',
    breakpoints: 'ブレークポイント：',
    steps: {
      small: '640px未満：1カラム。見出しはすべて1段階小さくし、左右の余白は{margin}pxにします。',
      medium: '640〜1023px：最大6カラム。ナビゲーションはメニューボタンにまとめます。',
      large: '1024〜1279px：12カラムとフルのナビゲーションバー。',
      wide: '1280px以上：コンテンツは{max}pxのままにし、周囲の余白だけを広げます。',
    },
    pictures: '画像',
    photos: '写真の処理：{photos}。',
    frames: 'フレーム：{name}（{detail}）。',
    pattern: '画像生成モデル向けの画像プロンプト。{subject}は画像に描く内容に置き換えてください：',
    materials: 'その他の制作物',
    slides:
      'スライド：1920×1080px。タイトルは{title}px（見出し1の2倍）、本文は24px以上、1枚につき1つの考え。上記のページパターンを切り替えて使ってください。',
    documents:
      'ドキュメント：本文{body}pt、見出し{h4}・{h3}・{h2}・{h1}pt。色とファミリーは同じものを使ってください。',
    posters:
      'ポスター：まずディスプレイサイズを決め（幅1080pxで{display}px）、それ以外ははっきり小さくしてください。',
    never: '禁止事項',
    tokensOnly:
      '上記のトークンにない色、フォント、サイズ、角丸、シャドウは絶対に使わないでください。',
    failing: '{bg}の上に{fg}の文字を置かないでください：{ratio}:1はAAを満たしません。',
  },
  forUserKind: (name, kind) => `${name}のスタイルで${KIND_JA[kind]}をデザインしてください。`,
  subject:
    '各画像のプロンプトはこのテンプレートに従い、`{subject}`を、必ず描く要素をすべて挙げた平易な1文に置き換えてください。例：「Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.」画像には文字、ロゴ、顔を含めないでください。',
  video: {
    intro: '{name}のスタイルで動画を制作してください。',
    motion: 'モーション',
    rules: '動画',
    personalities: {
      calm: '穏やか：ゆったりと柔らかく動き、弾む動きは一切ありません。イージング：ease-out。',
      smooth:
        'なめらか：要素は約12px滑るように動いて所定の位置に収まり、行き過ぎずに止まります。イージング：cubic-bezier(0.22, 1, 0.36, 1)。強めのease-outです。',
      spring:
        '弾力：要素は96％から拡大し、わずかに行き過ぎてから落ち着きます。イージング：スプリング。',
      'stop-motion':
        'コマ撮り：すべての動きを目に見える4段階で行い、1コマずつ撮影したように見せます。各要素は最大1°のランダムな傾きで着地します。',
      showcase:
        'ショーケース：1つの象徴的な動きで勢いを生み、そのほかはすべて静かに保ちます。イージング：cubic-bezier(0.22, 1, 0.36, 1)。',
    },
    parts: {
      heading: '見出しと数字',
      text: '文字とボタン',
      picture: '画像',
      other: 'アイコン、グラフ、図形',
    },
    entrance: '{part}の登場：{effect}、{ms}ms（{frames}フレーム）',
    stagger:
      '{ms}ms（{frames}フレーム）ずつずらし、動きのきっかけになった要素から外側へ広げてください。各要素は、直前の要素が3分の1まで進んだ時点で始めます。',
    exit: '退場は{min}–{max}msです。登場より40–50％短くして加速させるか、カメラと一緒に抜けさせてください。静止したあとのフェードアウトは使わないでください。',
    emphasis: '強調：{effect}、1回のみ。重要な数字または行動喚起に使ってください。',
    noEmphasis: '強調は動きではなく、大きさと色で行ってください。',
    transition:
      '象徴となるトランジションは、スタイル自身の素材から取ってください（紙が折れる・破れる、インクがにじむ、写真の中の物を通して写真が開く）：{effect}、{ms}ms（{frames}フレーム）。最も重要なカットに使います。',
    effects: {
      fade: 'フェードイン',
      'fly-up': '下から定位置へせり上がる',
      'fly-left': '左からスライドイン',
      zoom: '少し小さい状態から拡大',
      wipe: 'ワイプで現れる',
      typewriter: '1文字ずつタイプ表示',
      pulse: '1回脈打つ',
      grow: '少し拡大して落ち着く',
      teeter: '左右に小さく揺れる',
      spin: 'ちょうど1回転',
    },
    transitions: {
      fade: '地色が画面上の物体から溢れ出し、やがて引いて次のショットに変わる',
      dissolve: '2つのショットに共通する形や色でつなぐマッチカット',
      push: '次のショットが、すでに画面内で動いている向きに前のショットを押し出す',
      wipe: '画面の世界にある形（ページの端、ひと筆、フレームを横切る物体）によるワイプ',
      zoom: 'カメラが物体（窓、文字、点）を突き抜けて次のショットへ進む',
      cover:
        'フレームを横切る物体のあとについて、次のショットが前のショットの上へスライドして重なる',
      uncover: '前のショットがページやカードのようにスライドして外れ、次のショットが現れる',
      split: '画面の中の線に沿って、フレームが割れて開く',
      morph: '共通の要素が新しい位置へ移動する',
      circle: '画面上の物体（太陽、点、レンズ）から、アイリスが円形に開く',
    },
    frame:
      '画面：16:9（1920 × 1080）または9:16（1080 × 1920）、30 fps。文字と顔は安全領域に収め、各端から5％内側に置いてください。9:16ではさらに、アプリがボタンを置く上部15％と下部20％も空けてください。',
    shots:
      '1ショットは{min}–{max}sにしてください。各ショットで被写体が何をするかを書いてください（動作を表す動詞で。「現れる」は該当しません）。上記のレイアウトはショットごとに切り替えてください。',
    subject:
      'ページではなく被写体を撮ってください。被写体は{subject}で、すべてのショットで動き（移動する、回る、傾く、着地する）、カットをまたいで視線を導きます。半数以上のショットで、何かが回るようにしてください。',
    subjects: {
      photo: '写真の中の実物1つの切り抜き（船、カップ、自転車）',
      painting: '絵の具で描いた物体1つ（船、果物、鳥）',
      drawing: 'みずから線を描き進める線画の物体1つ',
      print: '版や判子のように彫った印刷モチーフ1つ（鳥、鍵、太陽）',
      craft: '紙または工芸の物体1つ（切り紙の鳥、折った船、縫ったハート）',
      digital: 'フラットなベクター物体またはピクトグラム1つ',
      'art-movement': 'その芸術運動ならではの形で描かれた物体1つ',
      'east-asian': '筆で描かれた物体1つ（魚、枝、月）',
      'world-folk': '民俗的なモチーフ1つ（鳥、花、人物）',
      design:
        '物のようにふるまう幾何学的な物体1つ（円盤と持ち手：持ち上げられ、傾けられ、置かれるフライパン）',
      animation: 'そのスタイルで描かれたキャラクターまたは小道具1つ',
      genre: 'そのジャンルを象徴する物体1つ',
      literature: '物語の世界にある物体1つ（本、ランプ、手紙）',
      profession: 'その職業の道具または製品1つ',
      'world-contemporary': 'その文化の街角や画面にある物体1つ',
    },
  },
  check: {
    strongest:
      '真っ先に見せたいもの一つに、このスタイルの最も強い表現を使う。本文と細部はすっきり読みやすくする。',
    share: '約{pct} %',
    ratio: 'タイプスケール：各段階の文字サイズは一つ下の{ratio}倍。',
    tiers: {
      display: 'ディスプレイ文字',
      heading: '見出し',
      label: 'ラベル',
      body: '本文',
    },
    cases: {
      upper: 'すべて大文字',
      lower: 'すべて小文字',
      title: '主要語の頭文字を大文字',
      sentence: '文頭と固有名詞の頭文字を大文字',
      'small-caps': 'スモールキャップ',
    },
    tier: '{tier}：{case}、字間{tracking} em、行の高さ{leading}',
    title: '仕上げる前の確認',
    colours: '次の色だけを使う：',
    shares: '次の色だけを使い、各色の面積をおおよそ指定の割合にする：',
    fonts: '使う書体とウェイトはこれだけ：{fonts}。',
    pairs: '本文に使う配色はこれだけ（4.5:1）：',
    large: '見出しと大きな文字には、コントラスト比が3:1以上の次の配色も使える：',
    pair: '{bg}地に{fg}（{ratio}:1）',
    buttons:
      '{bg}地のボタンラベル：4.5:1に達する色はない。最も高いのは{fg}の{ratio}:1なので、文字を大きく太くする。',
    avoid: '次のものは使わない',
    preview: 'プレビューやレンダリングができるなら、結果を見て、この項目に反する箇所を直す。',
  },
  never: {
    items: {
      colour: '配色セット',
      fonts: '書体の組み合わせ',
      layout: 'レイアウト',
      motion: 'モーション',
      texture: 'テクスチャ',
      ornaments: '装飾',
      charts: 'グラフのスタイル',
    },
    hues: '次の色相の主色またはアクセント色：{hues}',
    hue: {
      red: '赤',
      orange: 'オレンジ',
      yellow: '黄',
      green: '緑',
      cyan: 'シアン',
      blue: '青',
      purple: '紫',
      pink: 'ピンク',
    },
    flags: {
      gradient: 'グラデーションの塗り',
      shadow: 'あらゆる影',
      'soft-shadow': '柔らかくぼかした影（輪郭がくっきりした、ずらした影は可）',
      glow: '光彩',
    },
    rounded: '角丸',
    radius: '半径が短辺の{pct} %を超える角丸',
  },
}
