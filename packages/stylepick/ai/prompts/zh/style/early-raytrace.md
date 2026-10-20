---
id: early-raytrace
dimension: style
name: "早期光线追踪"
summary: "无尽棋盘格上的镜面球和玻璃体，空荡的天空，硬阴影，完美反射。"
swatch: ["#1B4F9C", "#D7263D", "#F2F2F2", "#F5C518", "#7FB2E5"]
winsBack: []
finish: [chrome]
tier: short
---

## 做法
主体用球、圆柱、圆锥、方块搭成，表面是镜面、玻璃或亮面三原色。它们立在延伸到清晰地平线的棋盘格平面上，天空空无一物，从深蓝渐变到浅蓝。一个点光源：阴影锐利，球与球互相映出倒影。边缘有轻微锯齿，除棋盘格外没有贴图。

## 作为点缀时
只借棋盘格地面上的一颗镜面球。

## 避免
柔和的全局光照、写实材质或脏污、复杂的有机模型、景深虚化。

## 生图提示词模板
`Early 1980s ray-traced computer graphic of {subject}: perfect mirror and glass spheres and simple solids standing on an infinite red and white checkerboard plane, hard sharp shadows, flawless reflections, primary colours, empty blue gradient sky down to the horizon, slightly aliased edges. No text, no logos, no faces.`
