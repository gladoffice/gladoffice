---
id: manual-line
dimension: style
name: "Dibujo lineal de manual de instrucciones"
summary: "Contornos uniformes sin sombreado, objetos simplificados y una flecha gruesa que muestra cada paso sobre blanco."
swatch: ["#FCFCFA", "#222222", "#D6D6D2", "#F2A93B"]
winsBack: ["svg-illustration"]
finish: [matte]
tier: short
---

## Cómo funciona
Dibuja los objetos con contornos limpios de un solo grosor, unos 2 px al tamaño final, sin sombreado, rayado ni textura. Reduce cada objeto a sus partes reconocibles y muéstralo en una vista de tres cuartos sencilla. Indica las acciones con una flecha gruesa, una línea curva de movimiento o un pequeño círculo de ampliación, usando como máximo un color de acento. Un paso por panel, mucho espacio blanco y la misma escala en todo el conjunto. En SVG, mantén cada objeto por debajo de unos treinta trazados y revísalo con svgQualityGate.

## Como detalle
Toma solo dibujos de contorno uniforme con una flecha de acción.

## Evita
El sombreado y los degradados, los grosores de línea variables, los detalles decorativos, los paneles abarrotados y las palabras dibujadas dentro de la imagen.

## Plantilla de prompt de imagen
`Instruction-manual line drawing of {subject}: uniform black outlines of equal weight, no shading, friendly simplified objects in a plain three-quarter view, one bold arrow showing the action, plenty of white space. No text, no numbers, no logos, no faces.`
