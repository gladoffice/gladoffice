---
id: raymarch-shader
dimension: style
name: "光线步进着色器"
summary: "平滑融合的形体无限重复，没入彩色雾中，带柔和阴影和环境光遮蔽。"
swatch: ["#101828", "#F2E9DC", "#E26D5A", "#6EC5B8", "#3C4C7A"]
winsBack: []
finish: [gradient]
tier: short
---

## 做法
主体用球、胶囊、圆角方块等平滑基本体搭成，彼此柔和融合。把它复制成无尽的阵列或隧道，没入与背景同色的雾里。一盏主光，柔和阴影，凹处压暗，表面哑光带一点高光。两三种颜色。镜头顺着重复的方向望进去。

## 作为点缀时
只借一个没入雾中的柔和融合形体。

## 避免
照片纹理、硬朗的多边形棱边、杂乱的多色场景、胶片颗粒。

## 生图提示词模板
`Raymarched shader render of {subject}: smooth signed-distance forms that melt into one another, an infinite repeating field of the forms fading into coloured fog, soft shadows and ambient occlusion, matte surfaces with a small highlight, two- or three-colour palette, clean real-time computer-graphics look. No text, no logos, no faces.`
