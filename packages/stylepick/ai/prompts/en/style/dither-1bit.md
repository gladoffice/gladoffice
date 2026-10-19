---
id: dither-1bit
dimension: style
name: "1-bit dithering"
summary: "Only black and white pixels, every grey built from ordered patterns or error-diffusion speckle."
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
---

## How it works
Reduce the image to black and white at a low resolution, about 512 pixels wide, then enlarge without smoothing. Build every mid-tone from pixel patterns: an ordered cross-hatch grid for smooth areas such as sky, error-diffusion speckle for organic surfaces. Keep at least five readable tone steps between solid black and white, and light the subject with strong contrast so its silhouette survives.

## As an accent
Borrow only one dithered grey band as a texture.

## Avoid
Grey pixels or smoothed edges, blurry upscaling, colour tints, patterns so fine they read as flat grey.

## Image prompt template
`{subject} as a 1-bit dithered image: only black and white pixels, mid-tones built from ordered Bayer crosshatch patterns and error-diffusion speckle, crisp square pixels with no anti-aliasing, low resolution, strong contrast. No text, no logos, no faces.`
