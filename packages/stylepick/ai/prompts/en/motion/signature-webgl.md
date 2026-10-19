---
id: signature-webgl
dimension: motion
name: "WebGL or three.js scene"
summary: "A real-time 3D scene as the signature element."
---

## How to use
Build one 3D scene with three.js or raw WebGL that reacts to scroll or pointer. Cap device pixel ratio at 2, pause when the tab is hidden or the canvas is off screen, dispose resources and provide a designed static fallback if WebGL fails.

## Avoid
Heavy scenes on phones without simplification, blank heroes when WebGL fails, unrelated 3D props.
