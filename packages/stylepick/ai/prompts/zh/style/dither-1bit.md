---
id: dither-1bit
dimension: style
name: "1 位抖动"
summary: "只有黑白两色像素，所有灰都由规则网点或误差扩散的噪点组成。"
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
---

## 做法
把画面缩到约 512 像素宽、只剩黑白两色，再不经平滑地放大。中间调全用像素图案：平滑区域用规则的交叉网格，有机表面用误差扩散的散点。黑白之间至少分出五级层次。主体用强对比的光，剪影要清楚。

## 作为点缀时
只借一条抖动出来的灰色带作纹理。

## 避免
灰色像素或平滑边缘、模糊的放大、带色调、图案细到看起来像平灰。

## 生图提示词模板
`{subject} as a 1-bit dithered image: only black and white pixels, mid-tones built from ordered Bayer crosshatch patterns and error-diffusion speckle, crisp square pixels with no anti-aliasing, low resolution, strong contrast. No text, no logos, no faces.`
