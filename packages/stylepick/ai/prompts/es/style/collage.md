---
id: collage
dimension: style
name: "Collage de técnicas mixtas"
summary: "Papel rasgado, recortes con trama de semitonos, marcas de pintura y cinta adhesiva, superpuestos a mano con ligeras inclinaciones."
swatch: ["#F1EADF", "#262626", "#D9502F", "#3C6E91", "#E9C46A"]
winsBack: []
finish: [matte]
tier: full
---

## Cómo funciona
Arma el sujeto con piezas de distintos materiales: papel de color rasgado, recortes de impresos con textura de semitonos, muestras de gouache y una tira de cinta de enmascarar. Cada objeto puede estar hecho de un material distinto: una tetera puede recortarse de una página impresa mientras su tapa está pintada. Coloca las piezas con ligeras inclinaciones y superpuestas, sujetas con cinta o pegamento.

## Textura y composición
Muestra los bordes reales de los materiales: la fibra blanca de un borde rasgado, la sombra bajo una pieza levantada, el ligero brillo de la cinta. Mezcla escalas libremente, pero conserva un objeto focal claro. Usa un fondo de papel o cartulina liso y deja el lado izquierdo más vacío para el texto. Limita el color a cuatro o cinco tonos más el negro y el papel, para que la variedad venga de la textura y no del ruido de color.

## Como detalle
Toma solo un borde de papel rasgado o una tira de cinta sobre una imagen.

## Evita
Palabras o letras legibles en los recortes, fotografías de personas reales, marcas comerciales, recortes digitales perfectamente limpios y montones caóticos sin punto focal.

## Plantilla de prompt para imágenes
`Mixed-media collage of {subject} made of torn coloured paper, cut halftone magazine scraps with no readable text, gouache marks and strips of masking tape, pieces layered at slight angles, analog texture on plain card. No text, no letters, no logos, no people, no faces.`

## Notas de código
Las imágenes deben ser mapas de bits generados. Evoca el collage en la composición con bloques girados de 1 a 2 grados, máscaras de bordes rasgados (`mask-image` con un borde de mapa de bits) y una imagen de tira de cinta. Mantén el cuerpo de texto en paneles limpios y sin girar para que siga siendo legible.
