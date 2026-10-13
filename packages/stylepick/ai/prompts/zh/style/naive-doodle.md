---
id: naive-doodle
dimension: style
name: "稚拙涂鸦"
summary: "马克笔画的抖线和潦草填色，像一页速写本那样轻松快活。"
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## 做法
在白纸上用马克笔快快地画，不修改。线条抖动，拐角对不太齐，透视靠猜。用潦草的笔触填色，留出白纸的空隙。这里可以直接用简单的几何形：圆圈太阳、三角屋顶、长方形的门。

## 质感与构图
颜色交叉的地方笔触叠出更深的线。主体周围散几颗随手画的小星星、弯弯线、圆点，不超过五个。背景保持白色或一种很淡的颜色，像画在纸上。左边开阔的纸面放文字，最好用手写或圆润的字体。

## 作为点缀时
只借一样：标题旁几道手绘弯弯线或小星星。

## 避免
干净的矢量精度、完美对称、平滑渐变、写实明暗、把每个空隙都塞满装饰。

## 生图提示词模板
`Naive doodle art of {subject} drawn with markers on plain paper: wobbly lines, imperfect perspective, scribbled fills, a few small doodled stars and squiggles around the subject, joyful and loose like a sketchbook page. No text, no logos, no people, no faces.`

## 代码实现提示
可以用 SVG 画：一种马克笔线宽，路径略带抖动(用固定种子，不要每次加载都变),圆头，三四种颜色，少于 50 条路径。渲染后按 SVG 质检清单检查;看起来生硬或凌乱就改用生成的位图。配手写展示字和抖动的边框(rough.js)。
