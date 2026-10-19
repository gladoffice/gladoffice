---
id: photogrammetry-melt
dimension: style
name: "溶けた3Dマップ"
summary: "壊れた衛星フォトグラメトリのメッシュとして描きます。塊状の木、垂れた屋根、壁に引き延ばされたテクスチャ、穴、切断されたタイルの縁が特徴です。"
swatch: ["#6F7A5A", "#A79C86", "#3E4A3A", "#C9C4B8", "#8AA0B8"]
winsBack: []
finish: [matte]
tier: short
---

## 表現方法
主題を自動再構成された3Dマップとして、バーチャル地球儀のように高い斜めの視点から見せてください。木は地面と一体化した緑の不格好な塊にし、細い部分は垂らしたり溶かしたりして、屋根の写真を壁に沿う長い筋に引き延ばしてください。メッシュの失敗箇所には穴を残し、場面は直線の切断面で終わらせ、その先は何もない灰色にしてください。日光はテクスチャに焼き込まれた平坦なものにし、実際の影はつけないでください。

## アクセントとして
引き延ばされた塊に溶けた木か屋根を1つだけ取り入れてください。

## 避けること
整ったローポリやゲーム用モデル、地図インターフェース、ラベルとピン、ブランドマーク、正確でくっきりした形状。

## 画像生成プロンプトのテンプレート
`Melted 3D photogrammetry map view of {subject}: a satellite-captured mesh gone wrong, seen from a high oblique angle, trees as lumpy fused green blobs, drooping roofs and melting thin parts, photo textures smeared down vertical surfaces in long streaks, holes in the mesh, a straight cut tile edge dropping into blank grey void, flat baked-in daylight. No text, no labels, no map pins, no interface, no logos, no people, no faces.`
