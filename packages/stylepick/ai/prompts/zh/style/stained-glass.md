---
id: stained-glass
dimension: style
name: "彩色玻璃"
summary: "宝石色的玻璃片由深色铅条分开，背后有光透过来发亮。"
swatch: ["#13161C", "#2A62B8", "#C8352B", "#E6B33A", "#3E8E5A"]
winsBack: []
finish: [matte]
tier: full
---

## 做法
把整个画面分成一块块彩色玻璃，用等宽的深色铅条连起来。每块是一种颜色，带着手工玻璃的浓淡变化和小气泡。光从后面透过来，颜色发亮，铅条几乎是黑的。形简化成玻璃匠能切出的块。

## 质感与构图
背景的玻璃块大，需要细节的地方块小。叶子之类的细节可以用深色的描绘线画在玻璃上。合适的话把场景框进拱形或方形的窗子里。左边用更大、更浅的玻璃块，让文字有一块更安静的底。

## 作为点缀时
只借一样：两三种颜色的铅条玻璃带，作分隔。

## 避免
宗教人物或圣像、单块玻璃内的渐变、细而抖的铅条、不透光的颜色、超过七种色相。

## 生图提示词模板
`Stained-glass window depicting {subject}: jewel-coloured glass panes separated by dark lead lines, light shining through, slight texture and bubbles in the glass, simplified shapes. No text, no religious figures, no logos, no people, no faces.`

## 代码实现提示
主图应是生成的位图。铅条分隔和小面板可以用 SVG:玻璃块用页面配色平涂，一种铅条线宽，少于 40 个形状，渲染后检查。底色用很深的颜色让玻璃发亮，文字用浅色。
