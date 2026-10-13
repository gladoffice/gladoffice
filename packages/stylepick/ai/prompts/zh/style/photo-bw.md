---
id: photo-bw
dimension: style
name: "黑白纪实"
summary: "现成光、银盐质感的黑白照片，黑是真黑，朴素诚实。"
swatch: ["#F4F4F2", "#141414", "#5C5C5C", "#A3A3A3"]
winsBack: []
finish: [matte]
tier: full
---

## 做法
只用现场光，冲印成影调完整的黑白：真正的黑、干净的白，中间至少分出五级灰。颗粒均匀可见，像高感光胶片。画面只记录在场的东西，不为好看而摆放，也不修掉瑕疵。

## 质感与构图
在与眼睛齐平或略高的位置取景，像一个旁观者。用强烈的明暗而不是颜色把主体从背景里分出来。画面一侧留一块更暗或更平的区域放文字。除非角度本身有意义，竖线保持竖直。一个小光源，比如门口或窗户，给画面分量。

## 作为点缀时
只借一样：影调完整、带颗粒的黑白处理，用在一两张辅助图上。

## 避免
棕褐或偏蓝的调色、HDR 光晕、没有真黑的灰蒙蒙中间调、假胶片边框、用数码噪点冒充颗粒、摆拍。

## 生图提示词模板
`Black-and-white documentary photograph of {subject}, silver gelatin print look, deep blacks and bright whites, visible film grain, available light only, quiet and honest. No text, no logos, no people, no faces.`

## 代码实现提示
照片必须是位图；只有在没有黑白原片时，才用 filter: grayscale(1) contrast(1.1) 转换彩色素材。底色用白或极浅的灰，正文近黑，让照片承担全部影调。不要另加彩色点缀；实在需要，只用一种低饱和的墨色。
