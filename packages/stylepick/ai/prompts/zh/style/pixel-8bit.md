---
id: pixel-8bit
dimension: style
name: "8 位像素"
summary: "粗大的可见像素、每个角色寥寥几色、平涂背景，像八十年代中期的家用游戏机。"
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
---

## 做法
在宽约 128 像素的小网格上画，用最近邻放大，每个像素都是硬边方块。每个角色只取固定色板里的三种颜色，不抗锯齿，不做抖动。背景是平色或简单图块，主体是几十像素高的清楚剪影。生成的图同样缩小、减色、再放大。

## 作为点缀时
只借一个粗像素小角色，或一排方块像素图块。

## 避免
模糊或大小不一的像素、平滑渐变、一个角色超过四种颜色、混用像素尺寸、高分辨率细节。

## 生图提示词模板
`8-bit pixel art of {subject}: very low resolution, chunky square pixels, three colours per sprite from a limited palette, no anti-aliasing, no dithering, flat colour background or simple tiles, readable silhouette. No text, no logos, no faces.`
