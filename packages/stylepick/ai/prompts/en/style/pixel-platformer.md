---
id: pixel-platformer
dimension: style
name: "Pixel platformer"
summary: "A side-view game level in crisp square pixels: grass-topped soil and brick ground, floating platforms, coins and chests, with layered parallax hills and clouds under a bright daytime sky."
swatch: ["#86CCF5", "#43A84B", "#9C5E36", "#C2553D", "#F2C24A"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
---

## How it works
Build the picture as one screen of a side-scrolling level on a 16-pixel tile grid, scaled up by a whole number so every pixel stays an even, sharp square. The ground is a row of tiles: grass tops over soil, with brick or stone blocks where the level steps up. Floating platforms, coins and small chests sit on the grid along a route that reads left to right. Every shape has a 1-pixel outline in a dark tone of its own colour, never pure black. Light comes from the upper left, with one highlight and one or two shades per material.

## Texture and composition
Behind the level, three or four parallax layers recede: near bushes, rolling hills, distant mountains and soft clouds, each paler and bluer than the one in front. The sky is a bright daytime blue; where it changes tone, it does so in a few flat bands or an ordered dither, never a smooth blend. Keep the ground in the lower third and leave the open sky above as calm space for text.

## As an accent
Borrow only one row of grass-topped ground tiles along the bottom edge, or a single coin.

## Avoid
Characters, items, blocks, pipes, interfaces and levels from known games (question-mark blocks, warp pipes, famous heroes); fake pixel art with blurred edges or pixels of uneven size; smooth gradients without dither; pure black outlines; smooth 3D toys (casual game art); a bare pixel technique with no level (16-bit and 8-bit pixel art).

## Image prompt template
`Side-view pixel art platformer level showing {subject}: a 16-pixel tile grid scaled up by a whole number, crisp square pixels with no anti-aliasing, grass-topped soil and brick ground tiles, floating platforms, coins and small chests, three or four parallax layers of hills and clouds, bright daytime sky with dithered bands, 1-pixel dark coloured outlines, light from the upper left, open sky across the top for text. No text, no interface, no logos, no faces, no copyrighted characters or game items.`

## Code notes
Show pixel pictures with `image-rendering: pixelated` and only at whole-number scales (2×, 3×, 4×). Build levels from GladOffice's pixel tiles, platforms, coins and parallax layers. Use square corners, 2 px borders in the dark outline colour and a pixel display face for headings, with body text in a clean sans set in the sky.
