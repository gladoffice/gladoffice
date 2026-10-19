---
id: retro-console-3d
dimension: style
name: "Late-1990s console 3D"
summary: "Low-resolution textures warping across jittery polygons, with dithering and distance fog, like late-1990s home console games."
swatch: ["#5A6470", "#8C8F7A", "#A65E3C", "#2F3D52", "#C9C2A8"]
winsBack: []
finish: [matte]
tier: short
---

## How it works
Model the subject with a few hundred polygons wrapped in small, blurry or pixelated textures, around 64 pixels square, that warp and swim across the faces. Let vertices jitter slightly off the grid, add ordered dithering to the shading and a thick distance fog that swallows the background in grey or murky blue. Render at about 320 by 240, then scale up. Lighting is flat or baked into vertex colours.

## As an accent
Borrow only a warped low-resolution texture or a foggy dithered backdrop.

## Avoid
Crisp modern shading, high-resolution textures, real-time reflections, recognisable game characters or console branding, smooth anti-aliased edges.

## Image prompt template
`Late-1990s home console 3D render of {subject}: low polygon count, small blurry warped textures, jittery vertices, ordered dithering, thick grey-blue distance fog, low resolution scaled up, flat vertex lighting. No text, no interface, no logos, no game characters, no faces.`
