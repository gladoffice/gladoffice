---
id: ascii
dimension: style
name: "ASCIIアート"
summary: "暗い画面に等幅文字で場面を描き、字形の密度で明暗を表します。"
swatch: ["#0C0F0C", "#33FF66", "#1E8F3E", "#FFB000"]
winsBack: [mono-costume]
finish: [matte]
tier: short
---

## 表現方法
等幅文字の固定グリッドで画像を作り、字形の密度を階調として使ってください。明るい部分には空白とピリオドを使い、暗くなるにつれてコロン、プラス、ハッシュ記号を使ってください。黒に近い画面に緑か琥珀色などの蛍光色1色、または紙の白に黒を使ってください。横幅は約80〜120列の粗いグリッドにして、各文字が読み取れるようにしてください。文字は質感としてだけ使い、単語は決して作らないでください。

## アクセントとして
文字で組んだ小さな形か、等幅文字の質感の帯だけを取り入れてください。

## 避けること
読める単語やコード、プロポーショナルフォント、3色以上の使用、文字の背後のグラデーション、写真に見えるほど細かいグリッドは避けてください。

## 画像生成プロンプトのテンプレート
`ASCII art of {subject}: image built from monospaced characters on a coarse grid, glyph density as tone from dots to hashes, single green phosphor colour on a near-black screen, characters as texture only. No readable words, no text, no logos, no faces.`
