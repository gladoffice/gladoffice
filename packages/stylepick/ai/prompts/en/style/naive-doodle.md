---
id: naive-doodle
dimension: style
name: "Naive doodle"
summary: "Wobbly marker lines and scribbled fills, joyful and loose like a page from a sketchbook."
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## How it works
Draw with felt-tip markers on plain paper, quickly and without correction. Lines wobble, corners do not quite meet, and perspective is guessed. Fill shapes with scribbled strokes that leave gaps of white paper. Simple geometric shapes are fine here: a circle sun, a triangle roof, a rectangle door.

## Texture and composition
Marker strokes overlap where colours cross, making darker lines. Scatter a few doodled extras around the subject, small stars, squiggles, dots, but no more than five. Keep the background white or one pale colour so the drawing feels like it sits on paper. Text can sit on the open paper on the left, ideally in a handwritten or rounded face.

## As an accent
Borrow only a few hand-drawn squiggles or stars near headings.

## Avoid
Clean vector precision, perfect symmetry, smooth gradients, realistic shading, crowds of decorations filling every gap.

## Image prompt template
`Naive doodle art of {subject} drawn with markers on plain paper: wobbly lines, imperfect perspective, scribbled fills, a few small doodled stars and squiggles around the subject, joyful and loose like a sketchbook page. No text, no logos, no people, no faces.`

## Code notes
Can be drawn in SVG: one marker stroke width with slightly jittered paths (seeded, not random per load), round caps, three or four colours, under 50 paths. Render and check against the SVG quality gate; if it looks stiff or messy, use a generated raster instead. A handwritten display face and wobbly borders (rough.js) fit.
