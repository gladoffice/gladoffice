---
id: flat-vector
dimension: style
name: "扁平矢量"
summary: "简化的几何形，无描边、无渐变，五种颜色和从容的留白。"
swatch: ["#F7F5F0", "#22313F", "#E4572E", "#29A19C", "#F3A712"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## 做法
把每个物件简化成几个干净的几何形：圆、圆角矩形、三角和弧。用五种颜色平涂，不描边、不渐变。光只用一侧更浅或更深的一块平色表示，不画明暗。边缘利落，形都对齐到一套统一的角度和圆角。

## 质感与构图
表面完全平整;如果要纹理，只用一次一种点或线的图案。让形和留白相互平衡，画面才透气。物件聚成一组放在右边，左边是素净的底色。颜色在不同物件间重复，整幅画读起来像一个系统。

## 作为点缀时
只借一样：一两个用同样形状和颜色画的小图标。

## 避免
四肢细长的企业插画人物、云和齿轮之类的通用科技图标、渐变、描边、投影、超过五种颜色。

## 生图提示词模板
`Clean flat vector illustration of {subject} with simplified geometric shapes, no outlines, no gradients, a limited palette of five colours, balanced negative space and crisp edges. No text, no logos, no people, no faces.`

## 代码实现提示
插图用 SVG 画：只用页面配色平涂，圆角统一，少于 50 个形状，除非全局都描边否则不描边。渲染后按 SVG 质检清单检查。配几何无衬线字、扁平按钮和一套统一的图标。
