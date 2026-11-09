---
id: pixel-8bit
dimension: style
name: "Pixel art de 8 bits"
summary: "Píxeles grandes y visibles, pocos colores por sprite y fondos planos, como una consola doméstica de mediados de los años ochenta."
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
source: {"prompt":"8df5e371"}
---

## Cómo funciona
Trabaja en una cuadrícula muy pequeña, de unos 128 píxeles de ancho, y amplía con vecino más próximo para que cada píxel sea un cuadrado de bordes duros. Asigna a cada sprite tres colores más transparencia de una paleta fija de unos 25, sin suavizado de bordes ni degradados con tramado. Los fondos deben ser de color plano o mosaicos repetidos sencillos; el motivo, una silueta legible de unas pocas decenas de píxeles de alto. Reduce, cuantiza y amplía las imágenes generadas del mismo modo.

## Como acento
Toma solo un sprite de píxeles grandes o una hilera de mosaicos de píxeles cuadrados.

## Evita
Píxeles borrosos o irregulares, degradados suaves, más de cuatro colores por sprite, tamaños de píxel mezclados, detalle de alta resolución.

## Plantilla de prompt de imagen
`Pixel art de 8 bits de {subject}: resolución muy baja, píxeles cuadrados gruesos, tres colores por sprite de una paleta limitada, sin suavizado de bordes, sin tramado, fondo de color plano o tiles sencillos, silueta legible. Sin texto, sin logotipos, sin rostros.`
