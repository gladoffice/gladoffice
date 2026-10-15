---
id: naive-doodle
dimension: style
name: "Garabato ingenuo"
summary: "Líneas temblorosas de marcador y rellenos garabateados, alegres y sueltos como una página de un cuaderno de bocetos."
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
---

## Cómo funciona
Dibuja con marcadores de punta de fieltro sobre papel liso, deprisa y sin corregir. Deja que las líneas tiemblen, que las esquinas no lleguen a unirse y que la perspectiva sea intuitiva. Rellena las formas con trazos garabateados que dejen huecos de papel blanco. Aquí sirven las formas geométricas sencillas: un sol circular, un tejado triangular, una puerta rectangular.

## Textura y composición
Superpón los trazos de marcador donde se crucen los colores para formar líneas más oscuras. Esparce unos pocos garabatos alrededor del motivo, estrellas pequeñas, líneas onduladas y puntos, pero no más de cinco. Mantén el fondo blanco o de un solo color pálido para que parezca un dibujo sobre papel. El texto puede ocupar el papel libre a la izquierda, preferiblemente con una tipografía manuscrita o redondeada.

## Como detalle
Toma solo unas pocas líneas onduladas o estrellas dibujadas a mano cerca de los títulos.

## Evita
Precisión vectorial impecable, simetría perfecta, degradados suaves, sombreado realista, multitudes de adornos que llenen cada hueco.

## Plantilla de prompt para imágenes
`Naive doodle art of {subject} drawn with markers on plain paper: wobbly lines, imperfect perspective, scribbled fills, a few small doodled stars and squiggles around the subject, joyful and loose like a sketchbook page. No text, no logos, no people, no faces.`

## Notas de código
Puedes dibujarlo en SVG: un solo grosor de trazo de marcador, trazados con ligeras variaciones controladas por semilla, sin aleatoriedad nueva en cada carga, extremos redondos, tres o cuatro colores y menos de 50 trazados. Renderiza y comprueba el resultado con el control de calidad de SVG; si queda rígido o desordenado, usa una imagen ráster generada. Encajan una tipografía de títulos manuscrita y bordes irregulares con rough.js.
