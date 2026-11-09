---
id: generative
dimension: style
name: "Campo de flujo generativo"
summary: "Miles de líneas finas trazadas a través de un campo de flujo con semilla, cuya densidad construye el contorno del tema."
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
source: {"prompt":"45f833b2"}
---

## Cómo funciona
Dibuja esto con código, no con un modelo de imágenes. Define un campo vectorial suave basado en ruido con una semilla fija, para que la misma semilla siempre produzca la misma imagen, y traza miles de líneas finas o partículas a lo largo de él. La densidad y la longitud de las líneas construyen la silueta del tema: escasas fuera, densas dentro. Usa una o dos tintas sobre blanco papel o azul marino profundo, con líneas de 0,5 a 1 px y opacidad baja. Deja un margen amplio y tranquilo.

## Como acento
Toma solo una franja de líneas fluidas con semilla como textura de fondo.

## Evita
Aleatoriedad sin semilla que cambie en cada carga, trazos gruesos, ciclos de colores de arcoíris, un campo tan uniforme que no aparezca ninguna forma, un mapa de bits que imite las líneas.

## Plantilla de prompt de imagen
`Dibujo generativo de campo de flujo de {subject}: miles de líneas finas trazadas a través de un campo de ruido suave, la densidad de líneas forma la silueta del motivo, uno o dos colores de tinta sobre blanco papel, solapamientos de baja opacidad, un margen amplio y tranquilo. Sin texto, sin logotipos, sin rostros.`
