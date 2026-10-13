---
id: paper-layers
dimension: style
name: "层叠剪纸"
summary: "五到七层彩色卡纸，切边利落，层与层之间投下柔和的影子。"
swatch: ["#F6EFE6", "#2D4B5A", "#E07A5F", "#81B29A", "#F2CC8F"]
winsBack: []
finish: [matte]
tier: full
---

## 做法
用五到七层彩色卡纸拼出画面，用锋利的刀裁好，层与层之间留出小缝叠起来。每层是一种平色；纵深来自每张纸投在下一层上的柔和影子。形要简化到剪刀能剪出的程度：顺滑的弧线、干净的尖角，没有细碎纹理。

## 质感与构图
卡纸带一点淡淡的纤维纹，边缘略微翘起。光从正面均匀打来，略偏上方，让影子往下、往一侧落。图层从后往前由浅到深排，夜景可以反过来。最后面的一层左侧保持素净，留给文字。

## 作为点缀时
只借一样：一道带柔和影子的波浪剪纸边，作分节。

## 避免
光面材质、3D 渲染般的光滑、描边、单层内的渐变、刀刻不出来的细节。

## 生图提示词模板
`Layered paper-cut art of {subject} made of five to seven sheets of coloured card stock with crisp cut edges, soft realistic shadows between layers creating depth, photographed straight on with even light. No text, no logos, no people, no faces.`

## 代码实现提示
主图应是生成的位图。简单的层叠分隔线可以用 SVG 或 CSS 形状，加 filter: drop-shadow(0 4px 6px rgb(0 0 0 / 0.15))，三到五层，用页面配色，渲染后检查。圆润的人文字体很配。
