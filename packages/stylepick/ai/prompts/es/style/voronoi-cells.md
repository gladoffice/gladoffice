---
id: voronoi-cells
dimension: style
name: "Celdas de Voronoi"
summary: "El motivo dividido en celdas convexas irregulares, pequeñas en los bordes y grandes en las zonas tranquilas, cada una de un color plano."
swatch: ["#F2F0EB", "#264653", "#2A9D8F", "#E9C46A", "#E76F51"]
winsBack: [svg-illustration]
finish: [matte]
tier: short
source: {"prompt":"f5364d6a"}
---

## Cómo funciona
Distribuye puntos semilla sobre la imagen, densos en los bordes y detalles del motivo y dispersos en las zonas vacías, y asigna a cada punto la región del plano más cercana a él. Rellena cada celda con un solo color plano tomado del motivo en ese lugar y sepáralas con finos espacios claros. Bastan unos cientos de celdas: al entrecerrar los ojos se reconoce el motivo, mientras cada celda sigue siendo un polígono convexo limpio.

## Como acento
Toma solo un campo de grandes celdas de Voronoi pálidas como fondo.

## Evita
Hexágonos o triángulos regulares, celdas del mismo tamaño en todas partes, degradados dentro de las celdas y texturas de barro agrietado.

## Plantilla de prompt de imagen
`{subject} representado como un mosaico de Voronói: la imagen dividida en celdas poligonales convexas irregulares alrededor de puntos semilla dispersos, celdas más pequeñas en bordes y detalles, celdas más grandes en zonas planas, cada celda rellena de un solo color plano, finos huecos pálidos entre las celdas. Sin texto, sin logotipos, sin rostros.`
