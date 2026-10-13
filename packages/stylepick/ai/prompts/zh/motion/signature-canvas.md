---
id: signature-canvas
dimension: motion
name: "canvas 2D"
summary: "在 2D 画布上做粒子、物理或生成式绘画。"
---

## 怎么用
用 2D 画布做粒子、简单物理或生成式图案，由 requestAnimationFrame 和带种子的随机数驱动。手机上的粒子数要合理，离屏时停止循环。画布尺寸随容器，像素比上限 2。

## 避免
不带种子的随机、无休止地占用 CPU、画布里的文字没有对应的 DOM 文本。
