---
id: pixel-overworld
dimension: style
name: "Top-down pixel RPG"
summary: "A tile map seen from above in crisp square pixels: grass, paths and a shoreline, small cottages with red tile roofs, trees and fences, little characters on the grid and a dialogue box at the bottom."
swatch: ["#4F9A48", "#E9C47C", "#4D93D0", "#C3473F", "#3D3654"]
winsBack: []
finish: [matte]
tier: full
---

## How it works
Build the scene as a map of 16-pixel tiles in an orthogonal top-down view: the ground is seen from directly above, while walls, trees, fences and people show their fronts. Grass, sandy paths, a shoreline, cottages with red tile roofs, trees, fences and signposts all snap to the grid, and tiles meet without seams. Building doors face down, towards the viewer. Characters are small, about one tile wide and a tile and a half tall, standing on tile centres. Use sixteen colours or fewer, with one or two shades per material and a dark ink outline that is never pure black.

## Texture and composition
Light comes from the upper left, and objects drop a small flat shadow in a darker tone of the ground below and to the right. Show one screen of a village, path or coast. Across the bottom fifth sits a dialogue box built as a 9-slice frame: a dark panel with a pale two-pixel border and notched pixel corners. Text goes in that box or in a calm stretch of grass or water.

## As an accent
Borrow only the 9-slice dialogue box, or a strip of grass and path tiles.

## Avoid
Isometric 45° views and diamond tiles (isometric styles); side-on painted backdrops (VGA adventure); four green shades and an LCD screen look (four-shade handheld pixel art); characters, monsters, maps and menus from known games; blurred or uneven pixels; more than sixteen colours; tiles that do not line up; doors facing up or sideways.

## Image prompt template
`Top-down pixel art role-playing game map showing {subject}: orthogonal top-down view on a 16-pixel tile grid, ground seen from above while walls and trees show their fronts, grass, sandy paths and a shoreline, small cottages with red tile roofs and doors facing down, trees and fences, at most 16 colours, crisp square pixels with no anti-aliasing, tiles aligned edge to edge, light from the upper left, an empty framed dialogue box across the bottom. No text, no other interface, no logos, no faces, no copyrighted characters.`

## Code notes
Show pixel pictures with `image-rendering: pixelated` and only at whole-number scales. Draw the dialogue box with `border-image` from a 3 × 3 pixel frame, so it stretches without blurring its corners. Build maps from GladOffice's top-down pixel tiles, buildings and figures. Use a pixel display face for names and headings and a clean sans for longer text.
