---
id: voronoi-cells
dimension: style
name: "泰森多边形"
summary: "主体被切成不规则的凸多边形，边缘处小、平坦处大，每格一个平涂色。"
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## 做法
在画面上撒种子点：主体边缘和细节处密，空白处疏，每个点占据离它最近的那片区域。每个格子填一个平涂色，取自主体在该处的颜色，格子之间留一道细浅缝。几百个格子就够：眯眼能认出主体，每格仍是干净的凸多边形。

## 作为点缀时
只借一片浅色的大泰森格子作背景。

## 避免
规则的六边形或三角形、所有格子一样大、格内渐变、干裂泥地的纹理。

## 生图提示词模板
`{subject} rendered as a Voronoi mosaic: the image divided into irregular convex polygon cells around scattered seed points, smaller cells along edges and details, larger cells in flat areas, each cell filled with one flat colour, thin pale gaps between cells. No text, no logos, no faces.`
