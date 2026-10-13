---
id: pen-line
dimension: style
name: "钢笔线描淡彩"
summary: "笃定的墨线、交叉排线的阴影，再上一层淡淡的双色水彩。"
swatch: ["#FAF7F0", "#1F1F1F", "#5E7FA3", "#D49A6A", "#9AA79C"]
winsBack: [svg-illustration]
finish: [matte]
tier: full
---

## 做法
先用细针管笔画出一切：笃定的轮廓，再用平行排线和交叉排线表现阴影。线条粗细略有变化，有时收得早一点，看得出是手画的。之后用两种颜色上一层放松的淡彩，不必填满每个形状，可以越过线条。

## 质感与构图
线条是主角，淡彩只暗示颜色和光。最亮的地方留白纸。背景画得比主体更淡更疏，让纵深从线的疏密中读出来。左侧开阔的纸面可以放文字。一些观察来的小细节，比如缺了口的杯沿、一块松动的石头，让画像是看着画的而不是编的。

## 作为点缀时
只借一样：几道手绘排线作分隔，或一幅小插图。

## 避免
完全等宽的机械线条、把颜色涂满到边、粗黑的卡通描边、抹掉所有抖动的数码平滑。

## 生图提示词模板
`Fine-liner ink drawing of {subject} with confident lines and crosshatching for shadow, finished with a light two-colour watercolour wash, precise but clearly hand-drawn, white paper. No text, no logos, no people, no faces.`

## 代码实现提示
主插图应是生成的位图。小的线描插图可以用 SVG,但要稀疏：一种线宽、圆头，只用墨色，少于 40 条路径，渲染后按 SVG 质检清单检查。底色用暖白，正文用近黑墨色。
