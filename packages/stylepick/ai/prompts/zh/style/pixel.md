---
id: pixel
dimension: style
name: "16 位像素"
summary: "看得见的方块像素、十六种颜色和抖动渐变，像九十年代中期的游戏。"
swatch: ["#1B1D2B", "#F4E9C8", "#E25A3C", "#3F8CD6", "#6FBF5B"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
---

## 做法
在小网格上画，每个像素都是看得见的方块，再不加平滑地放大。用固定的十六色调色板，不抗锯齿：边缘是台阶状的，干净利落。日落天空这类渐变用两种颜色间的有序抖动来做。物件背光的一侧有一像素的深色描边。

## 质感与构图
光从一个方向来，每种颜色两三级深浅。形在原始分辨率下也要认得出；一只杯子可能只有十二像素宽。背景用简单的平铺图案或平色色带。左边留一块安静的天空或墙面放文字，文字用像素字体或干净的无衬线。

## 作为点缀时
只借一样：一个像素小精灵，或一条抖动色带。

## 避免
边缘模糊或格子大小不一的假像素、超过十六种颜色、不抖动的渐变、一个画面里混用不同的像素大小。

## 生图提示词模板
`16-bit pixel art of {subject} with a limited palette of 16 colours, visible square pixels, no anti-aliasing, dithering for gradients, one light direction. No text, no logos, no people, no faces.`

## 代码实现提示
生成的图片会缩到 256×171，量化为 16 色，再用最近邻放大 6 倍。用 image-rendering: pixelated 显示。界面可以用像素展示字、直角、2 px 边框和 2 px 的像素硬投影。
