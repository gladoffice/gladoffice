---
id: risograph
dimension: style
name: "リソグラフ"
summary: "粒子のある蛍光特色インク、わずかな版ずれ、重ね刷りで生まれる新しい色。"
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
---

## 表現方法
画像を2〜3色の特色インクに分け、通常は蛍光ピンク、中間色の青、黄色をそれぞれ独立したベタ層として印刷してください。インクが重なると乗算で新しい色になり、ピンクと青は紫、黄と青は緑になります。層をわずかに版ずれさせ、縁に単色の細いハローが出るようにしてください。階調は滑らかなグラデーションではなく、粒状のディザパターンで作ってください。

## 質感と構図
非塗工紙の上に、粒子があり少し不均一なインクを載せてください。シンプルな平面形を使い、重なりで立体感を作ってください。紙は白かオフホワイトにし、広く見せてください。対象を右側に置き、左側は文字用に、淡い色を1色添える程度の無地の紙として残してください。

## アクセントとして
わずかに版ずれした、2色のインクで重ね刷りした形1つだけを取り入れてください。

## 避けること
滑らかなデジタルグラデーション、黒い輪郭、3色を超えるインク、完璧な見当合わせ、写真のような細部。

## 画像生成プロンプトのテンプレート
`Risograph print of {subject} in three fluorescent spot inks (fluorescent pink, medium blue, yellow), grainy texture, slight misregistration between layers, overprinting where inks overlap to create new hues, flat shapes. No text, no logos, no people, no faces.`

## コードに関する注意
粒子感を最もよく保つのは生成したラスター画像です。UIでは平面形に`mix-blend-mode: multiply`を使って重ね刷りを再現し、1つの層を1〜2pxずらして版ずれを作り、控えめな粒子のビットマップを加えてください。使うのは選んだインクだけにし、文字は濃いインク色にして、決して純黒にしないでください。
