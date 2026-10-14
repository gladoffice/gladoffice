---
id: voronoi-cells
dimension: style
name: "Cellules de Voronoï"
summary: "Le sujet découpé en cellules convexes irrégulières, petites sur les bords, grandes dans les zones calmes, chacune en aplat."
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
---

## Technique
Semez des points sur l’image, serrés le long des contours et des détails du sujet, clairsemés dans les vides, et attribuez à chaque point la zone du plan la plus proche de lui. Remplissez chaque cellule d’un aplat pris dans la couleur du sujet à cet endroit, séparé des autres par un mince interstice clair. Quelques centaines de cellules suffisent : le sujet se lit en plissant les yeux, chaque cellule reste un polygone convexe net.

## En appoint
N’empruntez qu’un champ de grandes cellules de Voronoï claires en fond.

## À éviter
Des hexagones ou des triangles réguliers, des cellules toutes de même taille, des dégradés dans les cellules, des textures de boue craquelée.

## Modèle de prompt d’image
`{subject} rendered as a Voronoi mosaic: the image divided into irregular convex polygon cells around scattered seed points, smaller cells along edges and details, larger cells in flat areas, each cell filled with one flat colour, thin pale gaps between cells. No text, no logos, no faces.`
