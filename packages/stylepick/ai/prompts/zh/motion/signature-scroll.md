---
id: signature-scroll
dimension: motion
name: "滚动叙事"
summary: "读者滚动时页面讲出一个故事。"
---

## 怎么用
把动画进度和滚动位置绑在一起：场景吸顶、元素沿路径移动、章节依次展开。用滚动驱动的 CSS 动画或 IntersectionObserver,任何时刻文字都可读，没有动画时故事也成立。

## 避免
劫持滚动、只有动画进行到一半才读得清的文字、很长的吸顶段落。
