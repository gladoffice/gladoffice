---
id: signature-canvas
dimension: motion
name: "canvas 2D"
summary: "在2D画布上做粒子、物理或生成式绘画。"
---

## 怎么用
用2D画布做粒子、简单物理或生成式图案，由requestAnimationFrame和带种子的随机数驱动。手机上的粒子数要合理，离屏时停止循环。画布尺寸随容器，像素比上限2。

## 避免
不带种子的随机、无休止地占用CPU、画布里的文字没有对应的DOM文本。
