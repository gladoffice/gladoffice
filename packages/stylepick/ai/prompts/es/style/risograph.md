---
id: risograph
dimension: style
name: "Risografía"
summary: "Tintas planas fluorescentes con grano y ligero desajuste de registro que se sobreimprimen para crear nuevos colores."
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
source: {"prompt":"78f3adef"}
---

## Cómo funciona
Separa la imagen en dos o tres tintas planas, normalmente rosa fluorescente, azul medio y amarillo, cada una impresa como una capa plana independiente. Donde se superponen, las tintas se multiplican y crean nuevos colores: rosa sobre azul da violeta y amarillo sobre azul da verde. Desajusta ligeramente el registro de las capas para que los bordes muestren finos halos de una sola tinta. Crea los tonos con patrones de tramado granulado, no con degradados suaves.

## Textura y composición
Deja la tinta granulada y algo irregular sobre papel sin estucar. Usa formas planas sencillas y deja que las superposiciones modelen el volumen. Mantén el papel blanco o de blanco roto y deja que se vea ampliamente. Coloca el tema a la derecha y conserva la izquierda como papel liso, quizá con un tono pálido para texto.

## Como acento
Toma solo una forma sobreimpresa en dos tintas, con un ligero desajuste de registro.

## Evita
Degradados digitales suaves, contornos negros, más de tres tintas, registro perfecto, detalle fotográfico.

## Plantilla de prompt de imagen
`Impresión en risografía de {subject} con tres tintas planas fluorescentes (rosa fluorescente, azul medio, amarillo), textura granulada, ligero desajuste de registro entre las capas, sobreimpresión donde las tintas se solapan para crear nuevos tonos, formas planas. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Los rásteres generados conservan mejor el grano. En la interfaz, simula la sobreimpresión con `mix-blend-mode: multiply` sobre formas planas, desplaza una capa de 1 a 2 px para desajustar el registro y añade un mapa de bits de grano sutil. Usa solo las tintas; mantén el texto en un color de tinta profundo, nunca negro puro.
