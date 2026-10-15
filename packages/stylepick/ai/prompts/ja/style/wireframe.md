---
id: wireframe
dimension: style
name: "ベクターワイヤーフレーム"
summary: "初期のベクターディスプレイのように、ほぼ黒い画面に細く光る稜線だけで3Dの形を描きます。"
swatch: ["#05080A", "#39FF88", "#1C7A4A", "#0E2A1E"]
winsBack: [glow, cyan-neon-on-black]
finish: [matte]
tier: short
---

## 表現方法
被写体を単純な3D形状として作り、稜線だけを細く均一な線で描き、塗りや陰影は付けないでください。ほぼ黒い背景に、緑かシアンの一色の蛍光色を使い、各線の周囲にかすかな光、交差部にわずかなにじみを付けてください。隠れた稜線はすべて表示するか、すべて消すか、一つの規則を選んで全体に統一してください。追加するのは多くても遠近感のあるグリッドの床だけにし、画面の残りは空けてください。

## アクセントとして
ワイヤーフレームの物体を一つか、光る透視グリッドの線だけを取り入れてください。

## 避けること
塗りや陰影のある面、複数の線色、太い線、シンセウェイヴの夕焼けやヤシ、密すぎてノイズになるメッシュ。

## 画像生成プロンプトのテンプレート
`3D vector wireframe of {subject}: simple geometry drawn only as thin even edges, single green phosphor colour on a near-black screen, faint glow and slight bloom at crossings, optional perspective grid floor, empty surroundings. No text, no logos, no faces.`
