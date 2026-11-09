---
id: paper-layers
dimension: style
name: "Papel recortado en capas"
summary: "De cinco a siete hojas de cartulina de color con bordes nítidos y sombras suaves entre capas."
swatch: ["#F6EFE6", "#2D4B5A", "#E07A5F", "#81B29A", "#F2CC8F"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"b2c5f382"}
---

## Cómo funciona
Construye la imagen con cinco a siete hojas de cartulina de color cortadas con una cuchilla afilada y apiladas con pequeños espacios entre ellas. Cada capa tiene un color plano; la profundidad surge de la sombra suave que cada hoja proyecta sobre la de atrás. Simplifica las formas hasta lo que unas tijeras puedan cortar: curvas suaves, puntas limpias y ninguna textura fina.

## Textura y composición
La cartulina tiene una textura de fibra tenue y bordes ligeramente elevados. Ilumina de frente de manera uniforme y un poco desde arriba para que las sombras caigan hacia abajo y a un lado. Ordena las capas de claras al fondo a oscuras delante, o al revés en escenas nocturnas. Deja lisa la parte izquierda de la capa más profunda para el texto.

## Como acento
Toma solo un borde ondulado de papel recortado con sombra suave como separador de secciones.

## Evita
Materiales brillantes, suavidad de render 3D, contornos, degradados dentro de una capa y detalles diminutos imposibles de cortar con una cuchilla.

## Plantilla de prompt de imagen
`Arte de papel recortado en capas de {subject}, hecho con cinco a siete hojas de cartulina de colores con bordes de corte nítidos, sombras suaves y realistas entre las capas que crean profundidad, fotografiado de frente con luz uniforme. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Las imágenes principales deben ser imágenes ráster generadas. Los separadores sencillos en capas pueden ser formas SVG o CSS con `filter: drop-shadow(0 4px 6px rgb(0 0 0 / 0.15))`, de tres a cinco capas con los colores de la paleta; compruébalos después de renderizarlos. La tipografía humanista redondeada combina bien con este estilo.
