---
id: pixel-platformer
dimension: style
name: "Plataformas en píxeles"
summary: "Crea un nivel de juego en vista lateral con píxeles cuadrados y nítidos: suelo de tierra con hierba y de ladrillo, plataformas flotantes, monedas y cofres, con capas de colinas y nubes en paralaje bajo un cielo diurno luminoso."
swatch: ["#86CCF5", "#43A84B", "#9C5E36", "#C2553D", "#F2C24A"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"45ad5e3d"}
---

## Cómo funciona
Construye una pantalla de un nivel de desplazamiento lateral en una cuadrícula de teselas de 16 píxeles. Amplíala por un factor entero para que todos los píxeles sean cuadrados iguales y nítidos. Forma el suelo con una hilera de teselas de tierra con hierba y usa bloques de ladrillo o piedra en los desniveles. Coloca en la cuadrícula plataformas flotantes, monedas y cofres pequeños a lo largo de una ruta de izquierda a derecha. Delimita cada forma con un contorno de 1 píxel en un tono oscuro de su propio color, nunca negro puro. Ilumina desde arriba a la izquierda, con un brillo y uno o dos tonos de sombra por material.

## Textura y composición
Distribuye el fondo en tres o cuatro capas de paralaje: arbustos cercanos, colinas onduladas, montañas lejanas y nubes suaves. Haz cada capa más pálida y azulada que la anterior. Usa un azul diurno luminoso para el cielo; cambia el tono con unas pocas franjas planas o un tramado ordenado, nunca con un degradado suave. Mantén el suelo en el tercio inferior y deja el cielo despejado para el texto.

## Como acento
Toma solo una hilera de teselas de suelo con hierba en el borde inferior, o una sola moneda.

## Evita
Evita personajes, objetos, bloques, tuberías, interfaces y niveles de juegos conocidos (bloques con interrogación, tuberías de teletransporte, héroes famosos). Descarta el falso pixel art de bordes borrosos o píxeles desiguales, los degradados suaves sin tramado, los contornos negros puros, los juguetes 3D lisos (juego casual para móviles) y la técnica de píxeles sin un nivel de juego (pixel art de 16 y 8 bits).

## Plantilla de prompt de imagen
`Nivel de plataformas en pixel art con {subject} en vista lateral: cuadrícula de teselas de 16 píxeles ampliada por un factor entero, píxeles cuadrados nítidos sin suavizado, teselas de tierra con hierba y suelo de ladrillo, plataformas flotantes, monedas y cofres pequeños, tres o cuatro capas de colinas y nubes en paralaje, cielo diurno brillante con franjas tramadas, contornos de color oscuro de 1 píxel, luz desde arriba a la izquierda y cielo despejado en la parte superior para el texto. Sin texto, interfaz, logotipos, rostros, personajes ni objetos de juego protegidos por derechos de autor.`

## Notas de código
Muestra las imágenes con `image-rendering: pixelated` y solo a escalas enteras (2×, 3×, 4×). Construye los niveles con las teselas de píxeles, plataformas, monedas y capas de paralaje de GladOffice. Usa esquinas cuadradas, bordes de 2 px del tono oscuro del contorno y una tipografía de píxeles en los títulos; coloca el cuerpo del texto en el cielo con una sans serif legible.
