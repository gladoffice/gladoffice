---
id: neo-brutalism
dimension: style
name: "Neo-brutalism"
summary: "Thick black outlines, hard offset shadows and flat saturated blocks, loud and direct."
swatch: ["#FFFDF5", "#111111", "#FF6B35", "#4ECDC4", "#FFE66D"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
---

## How it works
Draw every object with a thick black outline and fill it with one flat, saturated colour. Give each shape a hard, unblurred offset shadow in solid black, usually down and to the right. Shapes are simple and slightly clumsy on purpose, as if made quickly with a marker and a ruler. Colours are bright and unapologetic, several of them at once.

## Texture and composition
There is no texture and no gradient. Stack and overlap shapes with their shadows so depth reads as layered stickers. Use blocky, slightly oversized proportions. Align things to an obvious grid, but let one element tilt or break out. Keep a plain off-white or single-colour area on the left for text, framed by the same thick outline. Keep shadow offsets identical everywhere so the system stays consistent.

## As an accent
Borrow only one thick-outlined card with a hard offset shadow.

## Avoid
Soft blurred shadows, gradients, thin elegant lines, muted colour, rounded pastel softness.

## Image prompt template
`Neo-brutalist illustration of {subject}: thick black outlines, hard offset black shadows, flat saturated colour blocks, simple slightly clumsy shapes, off-white background. No text, no logos, no people, no faces.`

## Code notes
Built directly in CSS and SVG: `border: 3px solid #111`, `box-shadow: 4px 4px 0 #111`, flat fills, no radius or a small one. Illustrations in SVG under 40 shapes, checked after rendering. Use a heavy grotesque display face and keep the offset consistent on every component.
