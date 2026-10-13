---
id: risograph
dimension: style
name: "Risograph"
summary: "Grainy fluorescent spot inks, slightly out of register, overprinting into new colours."
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
---

## How it works
Separate the picture into two or three spot inks, typically fluorescent pink, a medium blue and yellow, each printed as its own flat layer. Where inks overlap they multiply into new colours: pink over blue makes violet, yellow over blue makes green. Layers are slightly out of register, so edges show thin halos of a single ink. Tones come from grainy dither patterns, not smooth gradients.

## Texture and composition
The ink sits grainy and a little uneven on uncoated paper. Use simple flat shapes and let overlaps do the modelling. Keep the paper white or off-white and leave it showing generously. Place the subject on the right and keep the left as plain paper with maybe one pale tint for text.

## As an accent
Borrow only one overprinted shape in two inks, slightly misregistered.

## Avoid
Smooth digital gradients, black outlines, more than three inks, perfect registration, photographic detail.

## Image prompt template
`Risograph print of {subject} in three fluorescent spot inks (fluorescent pink, medium blue, yellow), grainy texture, slight misregistration between layers, overprinting where inks overlap to create new hues, flat shapes. No text, no logos, no people, no faces.`

## Code notes
Generated rasters keep the grain best. In the UI, simulate overprint with `mix-blend-mode: multiply` on flat shapes, offset a layer by 1 to 2 px for misregistration, and add a subtle grain bitmap. Use the inks only; text stays in a deep ink colour, never pure black.
