---
id: generative
dimension: style
name: "Campo de flujo generativo"
summary: "Miles de líneas finas trazadas a través de un campo de flujo con semilla, cuya densidad construye el contorno del tema."
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
---

## Cómo funciona
Dibuja esto con código, no con un modelo de imágenes. Define un campo vectorial suave basado en ruido con una semilla fija, para que la misma semilla siempre produzca la misma imagen, y traza miles de líneas finas o partículas a lo largo de él. La densidad y la longitud de las líneas construyen la silueta del tema: escasas fuera, densas dentro. Usa una o dos tintas sobre blanco papel o azul marino profundo, con líneas de 0,5 a 1 px y opacidad baja. Deja un margen amplio y tranquilo.

## Como acento
Toma solo una franja de líneas fluidas con semilla como textura de fondo.

## Evita
Aleatoriedad sin semilla que cambie en cada carga, trazos gruesos, ciclos de colores de arcoíris, un campo tan uniforme que no aparezca ninguna forma, un mapa de bits que imite las líneas.

## Plantilla de prompt de imagen
`Generative flow-field drawing of {subject}: thousands of thin lines traced through a smooth noise field, line density forming the subject's silhouette, one or two ink colours on paper white, low-opacity overlaps, wide quiet margin. No text, no logos, no faces.`
