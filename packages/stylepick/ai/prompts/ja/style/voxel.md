---
id: voxel
dimension: style
name: "ボクセル"
summary: "同じ大きさの小さな立方体で場面を組み、柔らかなアンビエントオクルージョンで照らし、アイソメトリックの視点で見せます。"
swatch: ["#EAF2F8", "#7BBF6A", "#C9A26B", "#5B8FD9", "#4A4E5A"]
winsBack: []
finish: [matte]
tier: short
---

## 表現方法
3Dグリッド上で、すべての物体を同じ大きさの立方体で組んでください。曲線は階段状のブロックにし、各立方体の面は一色のベタ塗りにしてください。八〜十二色を使い、隣り合う立方体の色を少し変えて質感を出してください。角には柔らかなアンビエントオクルージョンを入れ、一つの穏やかな太陽光で照らしてください。アイソメトリックか高い斜めの視点から、浮かぶ地面のブロックに載せた場面を見せ、背景はシンプルなグラデーションにしてください。

## アクセントとして
小さなボクセルの物体を一つか、階段状の立方体の縁取りだけを取り入れてください。

## 避けること
大きさの異なる立方体、滑らかな曲面、面に貼る写真のテクスチャ、既知のゲームのブロックやキャラクター、硬い黒い影。

## 画像生成プロンプトのテンプレート
`Voxel art of {subject}: built from equal-sized cubes, each face one flat colour, eight to twelve colour palette with slight per-cube variation, soft ambient occlusion, gentle sunlight, isometric camera, floating ground block, plain gradient background. No text, no logos, no faces.`
