---
id: retro-console-3d
dimension: style
name: "初代主机 3D"
summary: "低分辨率贴图在抖动的多边形上扭曲，加上抖色和远景雾，像九十年代末的家用游戏机。"
swatch: ["#5A6470", "#8C8F7A", "#A65E3C", "#2F3D52", "#C9C2A8"]
winsBack: []
finish: [matte]
tier: short
---

## 做法
主体只用几百个多边形，贴上约 64 像素见方的模糊小贴图，在面上扭曲游移。顶点略微抖动，明暗加有序抖色，远处浓厚的灰色或浑浊蓝雾吞掉背景。先以约 320×240 的低分辨率渲染再放大。光照平淡，或烘焙在顶点色里。

## 作为点缀时
只借一块扭曲的低分辨率贴图，或一片有抖色的雾背景。

## 避免
现代的利落着色、高清贴图、实时反射、可辨认的游戏角色或主机品牌、平滑的抗锯齿边缘。

## 生图提示词模板
`Late-1990s home console 3D render of {subject}: low polygon count, small blurry warped textures, jittery vertices, ordered dithering, thick grey-blue distance fog, low resolution scaled up, flat vertex lighting. No text, no interface, no logos, no game characters, no faces.`
