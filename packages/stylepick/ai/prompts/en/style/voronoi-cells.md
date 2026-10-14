---
id: voronoi-cells
dimension: style
name: "Voronoi cells"
summary: "The subject broken into irregular convex cells, small along edges and large in calm areas, each one flat colour."
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## How it works
Scatter seed points over the image, dense along the subject's edges and details, sparse in empty areas, and give each point the region of the plane closest to it. Fill every cell with one flat colour sampled from the subject there, separated by thin pale gaps. A few hundred cells is enough: the subject reads when you squint, while each cell stays a clean convex polygon.

## As an accent
Borrow only a field of large pale Voronoi cells as a background.

## Avoid
Regular hexagons or triangles, equal cell sizes everywhere, gradients inside cells, cracked-mud textures.

## Image prompt template
`{subject} rendered as a Voronoi mosaic: the image divided into irregular convex polygon cells around scattered seed points, smaller cells along edges and details, larger cells in flat areas, each cell filled with one flat colour, thin pale gaps between cells. No text, no logos, no faces.`
