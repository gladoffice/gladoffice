---
id: film-noir
dimension: style
name: "黑色电影"
summary: "高反差黑白、百叶窗的条纹影子和烟雾弥漫的夜。"
swatch: ["#0C0C0C", "#EDEDED", "#6E6E6E", "#2A2A2A"]
winsBack: [pure-black]
finish: [matte]
tier: full
---

## 做法
像四十年代犯罪片的剧照那样拍或画：黑白、低调的硬光。一个强光源，街灯或窗户，把百叶窗的条纹影子投在墙上和物件上。大片区域沉入深黑。烟或雾飘过光束。角度略微倾斜，制造不安。

## 质感与构图
反差极端：高光利落，黑是真黑，中间调很少。表面湿润或光亮，能接住光。用强烈的斜线和画中框构图，比如门框和窗沿。左边留一块深黑区域放文字。胶片颗粒增加年代感。用一个亮点，一处反光或一道亮边，作视线最先落下的地方。

## 作为点缀时
只借一样：一张图片或面板上的一条百叶窗影子带。

## 避免
颜色、平均的平光、棕褐色调、人物或人脸、破坏年代感的现代物件。

## 生图提示词模板
`Film noir still of {subject}: high-contrast black and white, hard low-key light, slatted window-blind shadows, smoky night haze, wet glossy surfaces, film grain, slight dutch angle. No text, no logos, no people, no faces.`

## 代码实现提示
图像必须是位图。配黑底（这里允许纯黑）、米白正文和窄的高对比衬线或窄体无衬线。百叶窗影子可以用 CSS repeating-linear-gradient 叠在主图上。
