---
id: monochrome-ui
dimension: style
name: "Monochrome UI"
summary: "Interfaces in black, white and greys only: crisp hairlines, square or slightly rounded controls, strong type hierarchy and inverted black blocks for emphasis, with no accent colour."
swatch: ["#FFFFFF", "#0A0A0A", "#6E6E6E", "#D9D9D9", "#F2F2F2"]
tier: full
---

## How it works
Use no hue at all: white, black and two or three neutral greys. Hierarchy comes from type and contrast: a precise neo-grotesque or a monospaced face, bold black for titles, mid grey for secondary text, and inverted blocks (white type on black) for the primary action, the selected tab or a key figure. Structure the screen with 1px hairlines and a strict grid instead of cards and shadows. Controls are square or slightly rounded outlines; hover and selection fill them black. Pictures, where present, are black and white photographs. Charts use black, greys and patterns such as hatching and dots to tell series apart. The look can be light (white ground) or dark (black ground) and stays fully monochrome either way.

## Texture and composition
Crisp, flat and high in contrast. Align everything to a visible grid of rules, use large type for one key element per screen and keep the rest small and orderly.

## As an accent
Borrow only one inverted black block with white type as the primary action.

## Avoid
Any accent colour, coloured status lights or tinted greys; near-black grounds with glowing gradients and orbits (that is dark tech minimal); thick black outlines with hard offset shadows (neo-brutalism); low-contrast soft greys on paper white (e-ink screen); red colour fields and photo montage (Swiss style); shadows, gradients, blur and rounded bubbly shapes.

## Image prompt template
`Clean flat render of a monochrome user interface about {subject}: black, white and neutral greys only, crisp 1px hairlines on a strict grid, square outlined controls, inverted black blocks with white shapes for emphasis, black-and-white photograph thumbnails, hatched and dotted chart series, high contrast, no colour. Text as blurred unreadable shapes. No readable words, no logos, no people, no faces.`

## Code notes
Define the palette as neutral greys only and check that no component brings its own hue (links, focus rings, charts). Use 1px borders, `border-radius` 0 to 4 px and no `box-shadow`; show focus with a thick black or white outline. Use a neo-grotesque or a monospaced face. Motion is a short fade or an instant inversion on hover.
