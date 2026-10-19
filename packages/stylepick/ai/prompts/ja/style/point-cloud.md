---
id: point-cloud
dimension: style
name: "点群スキャン"
summary: "何百万ものスキャン点が被写体の表面を描き、空洞や欠落を伴って暗い空間に浮かびます。"
swatch: ["#0B0D12", "#2D6CDF", "#3FC1A5", "#F2D541", "#E9EEF2"]
winsBack: []
finish: [matte]
tier: short
---

## 表現方法
すべての表面を小さな丸い点で作り、形が分かるほど密にしつつ、向こう側が透けて見えるほど疎にしてください。視界が遮られた部分の穴、不揃いな縁、わずかに散る浮遊点、地面のスキャンリングなど、実際のスキャナーが生む特徴を残してください。点の色は高さに沿った青から黄への単一のカラーマップか、サンプリングした実際の色にしてください。ほぼ黒い空間に被写体を浮かせ、斜め前からの4分の3アングルで見せてください。

## アクセントとして
縁で薄れていく、まばらな色付きの点群だけを取り入れてください。

## 避けること
陰影の付いた中身の詰まった面、完全に均等な間隔、点の間を結ぶ光る線、シアンだけのパレット。

## 画像生成プロンプトのテンプレート
`3D point-cloud scan of {subject}: millions of tiny dots sampled from surfaces by a laser scanner, surfaces hollow and slightly see-through, missing patches where the scanner could not see, a few stray points, colour mapped by height from blue to yellow, floating in a dark void, three-quarter view. No text, no logos, no faces.`
