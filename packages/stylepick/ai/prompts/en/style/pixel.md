---
id: pixel
dimension: style
name: "16-bit pixel art"
summary: "Visible square pixels, sixteen colours and dithered gradients, like a mid-1990s game."
swatch: ["#1B1D2B", "#F4E9C8", "#E25A3C", "#3F8CD6", "#6FBF5B"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
---

## How it works
Draw on a small grid where every pixel is a visible square, then scale up without smoothing. Use a fixed palette of sixteen colours and no anti-aliasing: edges are stair-stepped and clean. Gradients such as a sunset sky are built from ordered dither patterns between two colours. Objects have a one-pixel dark outline on the side away from the light.

## Texture and composition
Lighting comes from one direction with two or three shades per colour. Keep shapes readable at the native resolution; a cup might be twelve pixels wide. Backgrounds use simple tiled patterns or flat colour bands. Leave a calm area of sky or wall on the left for text, which should be a pixel font or a clean sans.

## As an accent
Borrow only one pixel-art sprite or a dithered strip.

## Avoid
Fake pixel art with blurred edges or uneven grid sizes, more than sixteen colours, gradients without dither, mixing pixel sizes in one scene.

## Image prompt template
`16-bit pixel art of {subject} with a limited palette of 16 colours, visible square pixels, no anti-aliasing, dithering for gradients, one light direction. No text, no logos, no people, no faces.`

## Code notes
Generated images are reduced to 256 by 171 pixels, quantised to 16 colours and scaled up six times with nearest-neighbour. Display with `image-rendering: pixelated`. UI can use a pixel display face, square corners, 2 px borders and hard 2 px pixel shadows.
