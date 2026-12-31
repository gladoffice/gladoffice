---
id: microscopy
dimension: style
name: "Light microscopy"
summary: "The view through a light microscope: cells, crystals and diatoms in a round or full field, glowing with fluorescent dyes on black or stained pink and violet on white, with a scale bar and fine labels."
swatch: ["#0B0F14", "#E9F2EE", "#2FD48A", "#E0489B", "#3E7BE8"]
tier: full
---

## How it works
Show what a light microscope shows. There are two registers; choose one for a piece. In fluorescence, thin structures glow on a black field, each dye marking one thing: blue nuclei, green fibres, magenta membranes. In bright field, a thin section stained pink, violet or blue-green lies on white light, with cell walls, vessels and nuclei in clear rows. Crystals in polarised light and glass-like diatoms belong here too. The picture is a flat optical slice: one plane is sharp, what lies above or below is a soft glow. Frame it as the round field of the eyepiece or let it fill the page.

## Texture and composition
Everything must be believable for the subject: cells of one living tissue share a size, have nuclei and pack together; crystals have straight edges and flat faces, no cells; fibres are long crossing threads. Use the round field as the main shape of the layout, a thin scale bar in a corner of the page, black on a bright field and white on a dark one, and fine leader lines to short labels. Keep wide areas black or white.

## As an accent
Borrow only one round field with a scale bar, or a border of packed cells.

## Avoid
Grey relief with glowing edges (scanning electron micrograph); generated cell patterns without biology (Voronoi cells, reaction-diffusion); glowing DNA spirals, virus balls with spikes and blue molecule models; faces or eyes in cells; every dye at full strength at once; a picture of a microscope as decoration; labels that name the wrong thing.

## Image prompt template
`Light micrograph of {subject}: thin optical slice as seen through a microscope, structure true to the subject (living tissue: packed cells with single nuclei; crystals: straight edges and flat faces in polarised light, no cells; fibres: long crossing threads, no cells), fluorescent green, magenta and blue dyes glowing on a black field, or a pink and violet stained section on white light, one sharp focal plane with soft glow behind, circular field of view. No text, no scale bar, no labels, no logos, no DNA spirals, no faces.`

## Code notes
Mask pictures to circles, set the scale bar as a plain rule with its length in small type, and draw leader lines one pixel wide. Pair a precise grotesque with a monospaced face for measurements. In motion, a picture comes into focus slowly and the field drifts as if the slide were moved. Under reduced motion, show the sharp field.
