---
id: gaussian-splat
dimension: style
name: "Gaussian splatting"
summary: "Captura 3D con Gaussian splatting: centro fotorrealista, bordes disueltos en elipses translúcidas de color, fragmentos flotantes y manchas, con vacío alrededor."
swatch: ["#101114", "#C9B79C", "#5E7A6A", "#B8C7D9", "#D9708F"]
winsBack: []
finish: [matte]
tier: short
---

## Cómo funciona
Renderiza el centro del sujeto como una captura casi fotográfica, nítida y bien iluminada. Hacia los bordes, deshazlo en elipses translúcidas de color superpuestas, estiradas donde no llegaron las cámaras, como pinceladas de luz arrastrada. Suspende unos pocos fragmentos sueltos delante y deja que el suelo se deshilache en un disco irregular. Fuera de la zona capturada solo hay un vacío oscuro y uniforme.

## Como acento
Toma solo un borde que se disuelva en fragmentos elípticos translúcidos.

## Evita
Puntos separados, wireframes, recortes limpios, bloques de glitch, nitidez de borde a borde.

## Plantilla de prompt de imagen
`3D gaussian-splat capture of {subject}: photoreal and sharp in the centre, edges breaking into overlapping translucent coloured elliptical splats, stretched view-dependent smears where coverage is thin, stray floaters hanging in the air, the ground fading into a ragged disc, dark empty void beyond the captured area. No text, no interface, no logos, no people, no faces.`
