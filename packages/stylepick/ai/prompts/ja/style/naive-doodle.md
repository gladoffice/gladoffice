---
id: naive-doodle
dimension: style
name: "素朴な落書き"
summary: "揺れるマーカーの線と走り描きの塗りで、スケッチブックの1ページのような楽しさと気ままさを表します。"
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## 表現方法
無地の紙にフェルトペンで、素早く修正せずに描いてください。線は揺らぎ、角は少し合わず、遠近感は感覚でつけてください。白い紙の隙間が残る走り描きの線で形を塗ってください。丸い太陽、三角の屋根、長方形の扉といった単純な幾何学形でかまいません。

## 質感と構図
色が交差する場所ではマーカーの筆跡を重ね、濃い線にしてください。主題の周囲に小さな星、くねくねした線、点などの落書きを少し散らし、合計5個までにしてください。背景は白か1色の淡い色にし、紙の上に描いたように見せてください。文字は左側の空いた紙面に置けます。できれば手書き風か丸みのある書体にしてください。

## アクセントとして
見出しの近くに、手描きのくねくねした線や星を少しだけ取り入れてください。

## 避けること
整ったベクターの精密さ、完全な対称性、滑らかなグラデーション、写実的な陰影、すべての隙間を埋め尽くす装飾。

## 画像生成プロンプトのテンプレート
`Naive doodle art of {subject} drawn with markers on plain paper: wobbly lines, imperfect perspective, scribbled fills, a few small doodled stars and squiggles around the subject, joyful and loose like a sketchbook page. No text, no logos, no people, no faces.`

## コードに関する注意
SVGで描けます。マーカーの線幅は1種類とし、パスにはシードで制御したわずかな揺らぎを加え、読み込みごとにランダムに変えないでください。線端は丸く、色は3〜4色、パスは50未満にしてください。レンダリングしてSVGの品質基準に照らして確認し、硬すぎたり雑然として見えたりする場合は生成したラスター画像を使ってください。手書き風の見出し書体とrough.jsによる揺らぐ枠線が合います。
