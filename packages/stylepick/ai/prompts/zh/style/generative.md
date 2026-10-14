---
id: generative
dimension: style
name: "流场生成艺术"
summary: "数千条细线沿带种子的流场延伸，疏密之间勾出主体的轮廓。"
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
---

## 做法
用代码画，不用图像模型。用固定种子生成平滑的噪声向量场，同一种子总得到同一幅画，再沿场描出数千条细线或粒子。线的疏密组成主体剪影：外稀内密。只用一到两种墨色，配纸白或深藏青底，线宽 0.5 到 1 像素、低透明度。四周留宽边。

## 作为点缀时
只借一条流动的细线纹理带作背景。

## 避免
每次加载都会变的无种子随机、粗线条、彩虹循环配色、均匀到看不出形体的场、用位图冒充线条。

## 生图提示词模板
`Generative flow-field drawing of {subject}: thousands of thin lines traced through a smooth noise field, line density forming the subject's silhouette, one or two ink colours on paper white, low-opacity overlaps, wide quiet margin. No text, no logos, no faces.`
