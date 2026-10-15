---
id: generative
dimension: style
name: "生成的なフローフィールド"
summary: "シード付きのフローフィールドに沿って何千本もの細線を描き、その密度で主題の輪郭を作ります。"
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
---

## 表現方法
画像モデルではなくコードで描いてください。固定シードから滑らかなノイズベースのベクトル場を定義し、同じシードなら必ず同じ絵になるようにして、場に沿って何千本もの細線や粒子を描いてください。線の密度と長さで主題のシルエットを作り、外側をまばらに、内側を密にしてください。紙の白か濃紺の上に1〜2色のインクを使い、線幅は0.5〜1px、低い不透明度にしてください。広く静かな余白を残してください。

## アクセントとして使う場合
シード付きの流れる線の帯だけを、背景のテクスチャとして取り入れてください。

## 避けること
読み込むたびに変わるシードなしの乱数、太い線、虹色の循環、均一すぎて形の出ない場、線を模したビットマップは避けてください。

## 画像生成プロンプトのテンプレート
`Generative flow-field drawing of {subject}: thousands of thin lines traced through a smooth noise field, line density forming the subject's silhouette, one or two ink colours on paper white, low-opacity overlaps, wide quiet margin. No text, no logos, no faces.`
