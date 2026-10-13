---
id: signature-canvas
dimension: motion
name: "Canvas 2D"
summary: "Particles, physics or generative drawing on a 2D canvas."
---

## How to use
Use a 2D canvas for particles, simple physics or generative patterns, driven by requestAnimationFrame and a seeded random generator. Keep particle counts sane on phones and stop the loop when off screen. Size the canvas to its container and cap the pixel ratio at 2.

## Avoid
Unseeded randomness, endless CPU use, canvas text without a DOM equivalent.
