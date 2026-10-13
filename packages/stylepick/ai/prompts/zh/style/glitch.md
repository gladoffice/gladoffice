---
id: glitch
dimension: style
name: "故障艺术"
summary: "RGB 错位、像素排序、损坏的色块和扫描线，把坏掉的信号变美。"
swatch: ["#0B0B12", "#F2F2F2", "#FF2E63", "#08D9D6", "#7A5CFF"]
winsBack: [cyan-neon-on-black]
finish: [matte]
tier: full
---

## 做法
先有一张清楚的主体图，再有意地破坏它。把红、绿、蓝通道错开几个像素，让边缘带出彩色毛边。用像素排序把几条横带抹开。把一些矩形块换成错位或重复的块，像坏掉的视频文件。叠上细细的扫描线。破坏之下主体仍要认得出。

## 质感与构图
破坏集中在几条带里效果最好：几条重度失真的横带，中间夹着平静的区域。背景保持暗，让彩色毛边发亮。留一个完整的强形作锚点。文字放在左边一条平静、未失真的带上。毛边只用两种点缀色，其余去饱和，让破坏显得是有意的而不是噪音。

## 作为点缀时
只借一样：一个标题或一张图片边缘的 RGB 错位，只用一次。

## 避免
把一切都弄坏到看不出主体、损坏处出现可读文字、没有结构的随机噪点、默认就不停闪烁的动画。

## 生图提示词模板
`Digital glitch art of {subject}: RGB channel splits, horizontal pixel sorting, datamosh blocks and fine scanlines over a recognisable image, dark background, a few calm undistorted bands. No text, no logos, no people, no faces.`

## 代码实现提示
主图用生成的位图。小效果可以用 CSS：把文字复制两层，青和品红各偏移 2 px，用 mix-blend-mode: screen。默认不要做闪烁动画，并尊重减少动态效果设置。等宽字体只用于数据，不当装饰。
