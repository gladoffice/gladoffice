---
id: gaussian-splat
dimension: style
name: "Gaussian splatting"
summary: "Captura 3D con Gaussian splatting: centro fotorrealista, bordes disueltos en elipses translúcidas de color, fragmentos flotantes y manchas, con vacío alrededor."
swatch: ["#101114", "#C9B79C", "#5E7A6A", "#B8C7D9", "#D9708F"]
winsBack: []
finish: [matte]
tier: short
source: {"prompt":"7ed96cda"}
---

## Cómo funciona
Renderiza el centro del sujeto como una captura casi fotográfica, nítida y bien iluminada. Hacia los bordes, deshazlo en elipses translúcidas de color superpuestas, estiradas donde no llegaron las cámaras, como pinceladas de luz arrastrada. Suspende unos pocos fragmentos sueltos delante y deja que el suelo se deshilache en un disco irregular. Fuera de la zona capturada solo hay un vacío oscuro y uniforme.

## Como acento
Toma solo un borde que se disuelva en fragmentos elípticos translúcidos.

## Evita
Puntos separados, wireframes, recortes limpios, bloques de glitch, nitidez de borde a borde.

## Plantilla de prompt de imagen
`Captura de gaussian splatting 3D de {subject}: fotorrealista y nítida en el centro, bordes que se deshacen en splats elípticos translúcidos de colores superpuestos, borrones estirados que dependen del punto de vista donde la cobertura es escasa, restos flotantes sueltos (floaters) suspendidos en el aire, el suelo desvaneciéndose en un disco irregular, vacío oscuro más allá de la zona capturada. Sin texto, sin interfaz, sin logotipos, sin personas, sin rostros.`
