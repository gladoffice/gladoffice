---
id: dither-1bit
dimension: style
name: "Tramado de 1 bit"
summary: "Solo píxeles blancos y negros; cada gris se construye con patrones ordenados o puntos de difusión de error."
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
source: {"prompt":"7a85e607"}
---

## Cómo funciona
Reduce la imagen a blanco y negro y a baja resolución, unos 512 píxeles de ancho, y después amplíala sin suavizar. Construye todos los tonos medios con patrones de píxeles: una trama cruzada ordenada para zonas lisas como el cielo y puntos de difusión de error para superficies orgánicas. Mantén al menos cinco niveles tonales distinguibles entre el negro pleno y el blanco, e ilumina el tema con un contraste fuerte para conservar su silueta.

## Como acento
Toma solo una franja de gris tramado como textura.

## Evita
Píxeles grises o bordes suavizados, ampliación borrosa, tintes de color, patrones tan finos que parezcan un gris plano.

## Plantilla de prompt de imagen
`{subject} como imagen tramada de 1 bit: solo píxeles negros y blancos, medios tonos construidos con patrones ordenados de trama Bayer en rayado cruzado y moteado de difusión de error, píxeles cuadrados nítidos sin suavizado de bordes, baja resolución, contraste fuerte. Sin texto, sin logotipos, sin rostros.`
