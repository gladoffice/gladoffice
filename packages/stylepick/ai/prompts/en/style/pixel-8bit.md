---
id: pixel-8bit
dimension: style
name: "8-bit pixel art"
summary: "Chunky visible pixels, a few colours per sprite and flat backgrounds, like a mid-1980s home game console."
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
---

## How it works
Work on a very small grid, about 128 pixels wide, and scale up with nearest-neighbour so each pixel is a hard square. Give each sprite three colours plus transparency from a fixed palette of about 25, with no anti-aliasing and no dithered gradients. Backgrounds are flat colour or simple repeating tiles; the subject is a readable silhouette a few dozen pixels tall. Generated images are downscaled, quantised and enlarged the same way.

## As an accent
Borrow only one chunky sprite or a row of square pixel tiles.

## Avoid
Blurred or uneven pixels, smooth gradients, more than four colours per sprite, mixed pixel sizes, high-resolution detail.

## Image prompt template
`8-bit pixel art of {subject}: very low resolution, chunky square pixels, three colours per sprite from a limited palette, no anti-aliasing, no dithering, flat colour background or simple tiles, readable silhouette. No text, no logos, no faces.`
