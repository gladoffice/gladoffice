---
id: kinetic-type
dimension: style
name: "Kinetic typography"
summary: "Type that moves: huge bold words that slide, stretch, rotate, scale and swap letter by letter in time with a rhythm, on flat grounds in two or three strong colours."
swatch: ["#F4F1EA", "#111111", "#FF4A1C", "#2F5BFF", "#FFD23F"]
tier: full
---

## How it works
Words are the picture. Set a few words very large in a heavy or extended sans, often in capitals, filling the frame edge to edge, and make them move: letters drop in one by one, words slide in from the side and push the previous ones out, lines stretch, squash, rotate in 90° steps, scale up to fill the screen and cut to the next word. Motion follows a beat: quick entries, a short hold so each word can be read, then a crisp exit. Use two or three strong flat colours, with colour swaps on the beat between ground and type. Repetition, stacked lines and outlined and solid versions of the same word are typical. In a still frame the type is caught mid-motion: cropped, tilted, overlapping or blurred along its direction.

## Texture and composition
Flat, graphic and bold. Few words per screen, large and tightly spaced, set to a grid with hard alignments. Leave no small decoration; the type carries the design.

## As an accent
Borrow only one heading whose letters arrive one by one with a short stagger.

## Avoid
Physical moving sculptures, rods and layered strips (that is kinetic art); calm static grids of small type (Swiss style); hand-drawn letters (hand lettering); digital errors and broken pixels (glitch art); long sentences on screen; thin or script faces; motion so fast that words cannot be read; more than three colours.

## Image prompt template
`Bold kinetic typography frame of {subject}: huge heavy sans-serif letterforms caught mid-motion, cropped at the edges, tilted, stretched and overlapping, with motion blur along their direction, repeated outlined and solid letter shapes, two or three strong flat colours with a hard colour split. Letter shapes as abstract graphic forms with no readable words. No logos, no people, no faces.`

## Code notes
Split headings into words and letters (spans with `aria-hidden` copies, the full text kept for assistive technology) and animate `transform` and `opacity` with a short stagger. First-view entrances finish within 1.5 s; scroll-driven sequences can scale or slide words as the reader moves. Use heavy or extended sans faces and `font-variation-settings` for weight or width changes where the font allows. For reduced motion show the final state of every word at once.
