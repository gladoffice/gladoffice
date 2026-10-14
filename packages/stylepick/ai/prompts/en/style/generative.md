---
id: generative
dimension: style
name: "Generative flow field"
summary: "Thousands of fine lines traced through a seeded flow field, their density building the outline of the subject."
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
---

## How it works
Draw this with code, not an image model. Define a smooth noise-based vector field from a fixed seed, so the same seed always gives the same picture, and trace thousands of thin lines or particles along it. Line density and length build the subject's silhouette: sparse outside, dense inside. Use one or two inks on paper white or deep navy, lines 0.5 to 1 px at low opacity. Leave a wide, quiet margin.

## As an accent
Borrow only a strip of flowing seeded lines as a background texture.

## Avoid
Unseeded randomness that changes on every load, thick strokes, rainbow colour cycling, a field so even no form appears, a bitmap faking the lines.

## Image prompt template
`Generative flow-field drawing of {subject}: thousands of thin lines traced through a smooth noise field, line density forming the subject's silhouette, one or two ink colours on paper white, low-opacity overlaps, wide quiet margin. No text, no logos, no faces.`
