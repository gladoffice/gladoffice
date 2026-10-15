---
id: raymarch-shader
dimension: style
name: "Arte de shaders con raymarching"
summary: "Formas suaves fusionadas que se repiten sin fin en niebla de color, con sombras suaves y oclusión."
swatch: ["#101828", "#F2E9DC", "#E26D5A", "#6EC5B8", "#3C4C7A"]
winsBack: []
finish: [gradient]
tier: short
---

## Cómo funciona
Modela el tema con primitivas suaves, esferas, cápsulas y cajas redondeadas, unidas mediante fusiones suaves que disuelvan las juntas. Repítelo en una retícula o túnel infinito que se desvanezca en niebla del color de fondo. Usa una luz principal, sombras suaves y hendiduras oscuras; superficies mate con un pequeño reflejo. Limita la paleta a dos o tres colores: uno para la forma, otro para la niebla y un acento. Orienta la cámara hacia el fondo de la repetición.

## Como acento
Toma solo una forma de fusión suave que se desvanezca en la niebla.

## Evita
Texturas fotográficas, aristas poligonales duras, escenas multicolores recargadas, grano de película.

## Plantilla de prompt para imágenes
`Raymarched shader render of {subject}: smooth signed-distance forms that melt into one another, an infinite repeating field of the forms fading into coloured fog, soft shadows and ambient occlusion, matte surfaces with a small highlight, two- or three-colour palette, clean real-time computer-graphics look. No text, no logos, no faces.`
