---
id: pixel
dimension: style
name: "Pixel art de 16 bits"
summary: "Píxeles cuadrados visibles, dieciséis colores y degradados con tramado, como un juego de mediados de los años noventa."
swatch: ["#1B1D2B", "#F4E9C8", "#E25A3C", "#3F8CD6", "#6FBF5B"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"ed559e69"}
---

## Cómo funciona
Dibuja en una cuadrícula pequeña donde cada píxel sea un cuadrado visible y después amplía sin suavizado. Usa una paleta fija de dieciséis colores sin suavizado de bordes: los bordes deben ser escalonados y nítidos. Construye degradados, como el cielo de un atardecer, con patrones de tramado ordenado entre dos colores. Da a los objetos un contorno oscuro de un píxel en el lado opuesto a la luz.

## Textura y composición
Haz que la luz venga de una sola dirección, con dos o tres tonos por color. Mantén las formas legibles a la resolución original; una taza podría tener doce píxeles de ancho. Usa patrones de mosaico sencillos o franjas de color plano en los fondos. Deja a la izquierda una zona tranquila de cielo o pared para el texto, que debe usar una fuente de píxeles o una sans serif limpia.

## Como acento
Toma solo un sprite de pixel art o una franja con tramado.

## Evita
Falso pixel art con bordes borrosos o cuadrículas de tamaños irregulares, más de dieciséis colores, degradados sin tramado, mezcla de tamaños de píxel en una misma escena.

## Plantilla de prompt de imagen
`Pixel art de 16 bits de {subject} con una paleta limitada de 16 colores, píxeles cuadrados visibles, sin suavizado de bordes, tramado para los degradados, una sola dirección de luz. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Reduce las imágenes generadas a 256 por 171 píxeles, cuantiza a 16 colores y amplía seis veces con vecino más próximo. Muéstralas con `image-rendering: pixelated`. La interfaz puede usar una fuente de titulares de píxeles, esquinas rectas, bordes de 2 px y sombras de píxeles duras de 2 px.
