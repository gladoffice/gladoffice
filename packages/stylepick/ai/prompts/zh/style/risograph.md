---
id: risograph
dimension: style
name: "孔版印刷"
summary: "颗粒感的荧光专色，略微错版，叠印出新的颜色。"
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
---

## 做法
把画面拆成两三种专色，通常是荧光粉、中蓝和黄，每种各印一层平涂。墨重叠的地方正片叠底出新色：粉叠蓝成紫，黄叠蓝成绿。各层略微错版，边缘露出一圈单色的细边。调子来自颗粒状的抖动网点，不是平滑渐变。

## 质感与构图
墨在非涂布纸上带颗粒、略不均匀。用简单的平面形，让叠印来塑造形体。纸保持白或米白，并大量露出来。主体放右边，左边是素纸，最多铺一层淡色，放文字。

## 作为点缀时
只借一样：一个由两种墨叠印、略微错版的形。

## 避免
平滑数码渐变、黑色描边、超过三种墨、完美套准、照片细节。

## 生图提示词模板
`Risograph print of {subject} in three fluorescent spot inks (fluorescent pink, medium blue, yellow), grainy texture, slight misregistration between layers, overprinting where inks overlap to create new hues, flat shapes. No text, no logos, no people, no faces.`

## 代码实现提示
生成的位图最能保留颗粒。在界面里，用 mix-blend-mode: multiply 叠在平面形上模拟叠印，把一层偏移 1 到 2 px 模拟错版，再叠一层淡淡的颗粒位图。只用这几种墨；正文用深墨色，不用纯黑。
