---
id: voronoi-cells
dimension: style
name: "ボロノイセル"
summary: "被写体を不規則な凸多角形のセルに分け、輪郭沿いは小さく、穏やかな部分は大きくし、各セルを一色で塗ります。"
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## 表現方法
画像上に母点を配置し、被写体の輪郭や細部では密に、空いた部分ではまばらにしてください。各点に、その点に最も近い平面上の領域を割り当ててください。各セルをその場所の被写体から採った一色でベタ塗りし、細く淡い隙間で区切ってください。セルは数百個で十分です。目を細めると被写体が読め、各セルは整った凸多角形のままにしてください。

## アクセントとして
背景に、大きく淡いボロノイセルの面だけを取り入れてください。

## 避けること
正六角形や正三角形、どこでも同じ大きさのセル、セル内のグラデーション、ひび割れた泥の質感。

## 画像生成プロンプトのテンプレート
`{subject} rendered as a Voronoi mosaic: the image divided into irregular convex polygon cells around scattered seed points, smaller cells along edges and details, larger cells in flat areas, each cell filled with one flat colour, thin pale gaps between cells. No text, no logos, no faces.`
