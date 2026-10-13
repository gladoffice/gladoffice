---
id: blueprint
dimension: style
name: "蓝图"
summary: "深蓝纸上的白色细线工程图，带构造线，正投影一样精确。"
swatch: ["#123A73", "#F2F6FC", "#7FA4D9", "#0B2550"]
winsBack: [decorative-dots]
finish: [matte]
tier: full
---

## 做法
把主体画成工程图：深蓝纸上细而均匀的白线，用正视、侧视或平面图，加上简单的轴测图。构造线、中心线和带箭头的尺寸线都是画面的一部分。弧线像圆规画的一样准。没有明暗;纵深来自多个视图的叠合和线的层级。

## 质感与构图
用两三种线宽：粗线画轮廓，中线画细节，极细线画构造。图下可以垫一层淡淡的网格。纸面可以有轻微斑驳和折痕。在右边按共用的轴线排几个视图，左边留出清楚的区域放文字。

## 作为点缀时
只借一样：几道尺寸线，或某一节背后淡淡的网格。

## 避免
图里出现可读的文字或数字、明暗、白和蓝以外的颜色、潦草的徒手线、上面什么都没画的装饰网格。

## 生图提示词模板
`Technical blueprint of {subject}: thin white line drawing on deep blue paper, construction lines, orthographic and axonometric views, dimension lines without numbers, precise and clean. No text, no letters, no numbers, no logos, no people, no faces.`

## 代码实现提示
这个风格很适合 SVG:两三种固定宽度的白色描边，不填色，对齐网格。每张图不超过 60 条路径，渲染后检查。底色用深蓝，正文用米白，等宽字体只用于尺寸和数据。
