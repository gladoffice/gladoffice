---
id: halftone-pop
dimension: style
name: "Impresión pop de semitonos"
summary: "Grandes puntos de semitono visibles, color plano audaz y una línea de contorno gruesa, con la energía de un cómic impreso."
swatch: ["#FFF6E5", "#111111", "#E63A2E", "#1E5BD8", "#FFD23F"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"31259e87"}
---

## Cómo funciona
Dibuja al sujeto con una línea de contorno negra gruesa y rellénalo con colores planos y audaces. Construye el sombreado con grandes puntos de semitono visibles de un solo color, más densos hacia la sombra. Deja las capas de color ligeramente desalineadas respecto al contorno, como en la impresión barata. Limita la paleta a colores primarios, negro y el papel. Elige un objeto protagonista y haz que ocupe casi todo el encuadre; las impresiones pop gritan una idea cada vez, así que los objetos secundarios deben ser más pequeños y sencillos.

## Textura y composición
Los puntos deben ser lo bastante grandes para verse a un tamaño de visualización normal y alinearse con un ángulo regular. Usa contraste y escala para dar dramatismo: recorta de cerca, inclina ligeramente y acerca al sujeto hacia quien mira. El fondo puede ser un único color plano o un campo de puntos. Deja un lado liso para el texto.

## Como acento
Toma solo una zona de puntos de semitono grandes detrás de un título o una imagen.

## Evita
Globos de diálogo, letras, efectos sonoros, degradados suaves, detalle fino, colores apagados o pastel.

## Plantilla de prompt de imagen
`Serigrafía pop art de {subject} con grandes puntos de semitono bien visibles, áreas de color planas e intensas, una gruesa línea negra de contorno y un ligero desajuste de registro, aire de impresión de cómic lleno de energía. Sin texto, sin rotulación, sin bocadillos, sin logotipos, sin personas, sin rostros.`

## Notas de código
Los campos de semitonos pueden construirse en CSS con un patrón de puntos de `radial-gradient` o patrones SVG con los colores de la paleta; conviene que las ilustraciones principales sean archivos ráster generados. Combina con una tipografía de títulos gruesa y condensada y botones planos de alto contraste.
