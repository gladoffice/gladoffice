---
id: cad-render
dimension: style
name: "CADビューポートのレンダリング"
summary: "主題を精密な灰色のソリッドモデルとし、暗い稜線と、アクセントカラーの切断面を1か所に使います。"
swatch: ["#E9ECEF", "#B8BEC4", "#3A4048", "#E36414", "#4C6EF5"]
winsBack: []
finish: [matte]
tier: short
---

## 表現方法
機械加工部品に必要な面取り、丸み、穴を設け、主題を精密なソリッドとしてモデリングしてください。均一なマットの明るい灰色で着色し、各稜線に暗い線を引いてください。平坦な光で各面の差を灰色の2〜3段階に抑えてください。無地の淡い背景に、斜め方向の3/4ビューの軸測図で見せ、1つの切断面か分解した部品を単一のアクセントカラーにし、細い寸法線を少し添えてください。

## アクセントとして使う場合
暗い稜線の付いた灰色のソリッドの陰影だけを取り入れてください。

## 避けること
写真のような材質や反射、有機的に彫刻した形、ツールバーなどの雑多なUI、読める数字は避けてください。

## 画像生成プロンプトのテンプレート
`CAD viewport render of {subject}: clean solid model in matte light grey with crisp dark edge lines on every face boundary, smooth flat shading, axonometric three-quarter view, one face cut away as a section in an accent colour, thin dimension lines without readable numbers, pale grey background. No text, no logos, no faces.`
