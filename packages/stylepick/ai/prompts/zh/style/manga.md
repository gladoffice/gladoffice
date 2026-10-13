---
id: manga
dimension: style
name: "黑白日漫"
summary: "利落的墨线、网点纸和速度线，像一格漫画那样戏剧地取景。"
swatch: ["#FAFAF7", "#111111", "#8A8A8A", "#C9C9C9"]
winsBack: [pure-black]
finish: [matte]
tier: full
---

## 做法
用粗细有变化的利落黑墨线作画：轮廓和近物粗，细节和远处细。中间调用机械网点和网点渐变而不是灰色涂抹。加速度线或集中线射向主体制造能量，夜色和阴影用实黑。全部是黑白。

## 质感与构图
像一格戏剧性的画面那样取景：低或高的角度、强透视、紧裁关键物件。背景视情绪可以很细，也可以只剩网点和线。左边留一块白或平网点的空白放文字。用密集的黑和开阔的白之间的对比引导视线。

## 作为点缀时
只借一样：某个标题背后的一块网点，或一片速度线。

## 避免
对话气泡、拟声字、颜色、柔和的灰色笔刷、脸和角色。

## 生图提示词模板
`Black-and-white manga panel art of {subject}: crisp ink lines of varied weight, screentone dots, speed lines, solid blacks, dramatic framing and perspective, no speech bubbles. No text, no lettering, no logos, no people, no faces.`

## 代码实现提示
图像必须是生成的位图。网点块可以用 CSS radial-gradient 在白底上画黑点。配纯白和纯黑(这里允许纯黑)、粗重的窄体展示字，以及 2 到 3 px 像分格框一样的分节边框。
