---
id: xerox-zine
dimension: style
name: "复印小志"
summary: "高反差的碳粉、斑点和剪贴的边，在复印机上又快又便宜地做出来。"
swatch: ["#F2F2EE", "#0A0A0A", "#8C8C8C", "#D7262E"]
winsBack: [pure-black]
finish: [matte]
tier: full
---

## 做法
一切看起来都是复印出来的：便宜白纸上的黑碳粉，中间调被压成纯黑或纯白。图片用剪刀剪下再贴上，边缘看得见，还有点歪。复印机的噪点留下斑点、条纹，以及盖子没合上时边缘发黑。把来源不同、大小不同的图拼在一起。

## 质感与构图
反差极端，质感粗糙。各块略带角度地叠放，边缘露出胶带或胶水的影子。一侧排得满，另一侧大部分留白放文字，文字像打字机打的或贴上去的。一个红色的印章状形状可以是唯一的颜色。同一张图用两种尺寸重复，或者复印两遍，第二遍更黑更糙，这种劣化正是魅力所在。

## 作为点缀时
只借一样：一条带斑点的碳粉质感，或一道剪纸边。

## 避免
平滑渐变、干净的矢量形、全彩、图里可读的文字、精致的数码拼贴。

## 生图提示词模板
`Photocopied zine page showing {subject}: high-contrast black-and-white toner texture, speckles and streaks, cut-and-paste edges at slight angles, cheap white paper. No readable text, no logos, no people, no faces.`

## 代码实现提示
图像必须是位图。界面里用纯黑和米白，剪下来的色块用 transform: rotate(-1deg) 稍稍转一下，再叠一层碳粉斑点位图。适合打字机字体或窄体怪诞无衬线;点缀最多一种红。
