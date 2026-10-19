---
id: photogrammetry-melt
dimension: style
name: "Mapa 3D derretido"
summary: "Escena como una malla de fotogrametría satelital defectuosa: árboles amorfos, tejados caídos, texturas estiradas por las paredes, agujeros y bordes de tesela cortados."
swatch: ["#6F7A5A", "#A79C86", "#3E4A3A", "#C9C4B8", "#8AA0B8"]
winsBack: []
finish: [matte]
tier: short
---

## Cómo funciona
Muestra el sujeto como un mapa 3D reconstruido automáticamente, visto desde arriba en ángulo oblicuo, como en un globo virtual. Los árboles son bultos verdes unidos al suelo; las partes finas caen o se derriten; las fotos de tejados se estiran pared abajo en largas franjas. Deja agujeros donde falló la malla y termina en un borde recto cortado, con vacío gris más allá. La luz diurna es plana, incorporada a las texturas, sin sombras reales.

## Como acento
Toma solo un árbol o tejado derretido en una masa estirada.

## Evita
Modelos low poly o de videojuegos limpios, interfaz de mapa, etiquetas y marcadores, marcas comerciales, geometría precisa y nítida.

## Plantilla de prompt de imagen
`Melted 3D photogrammetry map view of {subject}: a satellite-captured mesh gone wrong, seen from a high oblique angle, trees as lumpy fused green blobs, drooping roofs and melting thin parts, photo textures smeared down vertical surfaces in long streaks, holes in the mesh, a straight cut tile edge dropping into blank grey void, flat baked-in daylight. No text, no labels, no map pins, no interface, no logos, no people, no faces.`
