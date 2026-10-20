---
id: signature-canvas
dimension: motion
name: "Canvas 2D"
summary: "2D canvasで粒子、物理、生成描画を行います。"
---

## 使い方
requestAnimationFrameとシード付き乱数生成器で動かす2D canvasで、粒子、単純な物理、生成パターンを作ってください。スマートフォンでは粒子数を適切に抑え、画面外ではループを停止してください。canvasをコンテナのサイズに合わせ、ピクセル比の上限を2にしてください。

## 避けること
シードなしの乱数、終わりのないCPU使用、対応するDOMがないcanvas内のテキスト。
