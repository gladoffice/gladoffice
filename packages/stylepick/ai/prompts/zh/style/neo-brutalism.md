---
id: neo-brutalism
dimension: style
name: "新粗野"
summary: "粗黑描边、硬偏移投影和平涂的饱和色块，响亮直接。"
swatch: ["#FFFDF5", "#111111", "#FF6B35", "#4ECDC4", "#FFE66D"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
---

## 做法
每个物件都用粗黑线描边，里面填一种平而饱和的颜色。每个形都带一道不模糊的硬偏移投影，实心黑，通常往右下。形简单、故意有点笨，像用马克笔和尺子匆匆做出来的。颜色明亮、毫不收敛，可以同时用好几种。

## 质感与构图
没有纹理，没有渐变。形和它们的投影堆叠、重叠，纵深读起来像一层层贴纸。比例方正、略显过大。元素对齐到明显的网格，但让一个元素倾斜或冲出去。左边留一块米白或单色区域放文字，用同样的粗描边框起来。投影的偏移处处一样，系统才统一。

## 作为点缀时
只借一样：一张带硬偏移投影的粗描边卡片。

## 避免
柔和的模糊投影、渐变、纤细优雅的线、低饱和色、圆润粉彩的柔软感。

## 生图提示词模板
`Neo-brutalist illustration of {subject}: thick black outlines, hard offset black shadows, flat saturated colour blocks, simple slightly clumsy shapes, off-white background. No text, no logos, no people, no faces.`

## 代码实现提示
直接用 CSS 和 SVG 做：border: 3px solid #111、box-shadow: 4px 4px 0 #111、平涂、不加或只加很小的圆角。插图用 SVG，少于 40 个形状，渲染后检查。配粗重的怪诞无衬线展示字，每个组件的偏移保持一致。
