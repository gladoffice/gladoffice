---
id: pixel-overworld
dimension: style
name: "RPG cenital en píxeles"
summary: "Crea un mapa de teselas en vista cenital con píxeles cuadrados y nítidos: hierba, caminos y una orilla, casitas con tejados de tejas rojas, árboles y vallas, pequeños personajes en la cuadrícula y un cuadro de diálogo al pie."
swatch: ["#4F9A48", "#E9C47C", "#4D93D0", "#C3473F", "#3D3654"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"cdbd9ae7"}
---

## Cómo funciona
Construye el mapa con teselas de 16 píxeles en vista cenital ortogonal: muestra el suelo directamente desde arriba y las paredes, árboles, vallas y personas de frente. Ajusta a la cuadrícula la hierba, los caminos de arena, la orilla, las casitas de tejas rojas, los árboles, las vallas y las señales. Une las teselas sin juntas. Orienta las puertas hacia abajo, de cara al espectador. Centra los personajes en las teselas y dales alrededor de una tesela de ancho y una y media de alto. Usa dieciséis colores como máximo, uno o dos tonos por material y un contorno de tinta oscuro, nunca negro puro.

## Textura y composición
Ilumina desde arriba a la izquierda y proyecta una sombra pequeña y plana hacia abajo a la derecha con un tono más oscuro del suelo. Muestra una pantalla de pueblo, camino o costa. Ocupa el quinto inferior con un cuadro de diálogo de 9 segmentos: un panel oscuro con un borde claro de dos píxeles y muescas en las esquinas. Coloca el texto en el cuadro o en una zona despejada de hierba o agua.

## Como acento
Toma solo el cuadro de diálogo de 9 segmentos o una franja de teselas de hierba y camino.

## Evita
Evita las vistas isométricas a 45° y las teselas en rombo (estilos isométricos), los fondos pintados en vista lateral (aventura gráfica VGA), los cuatro tonos verdes y el aspecto de pantalla LCD (pixel art portátil a cuatro tonos), así como personajes, monstruos, mapas y menús de juegos conocidos. No uses píxeles borrosos ni desiguales, más de dieciséis colores, teselas desalineadas ni puertas orientadas hacia arriba o a los lados.

## Plantilla de prompt de imagen
`Mapa de juego de rol en pixel art con {subject}: vista cenital ortogonal sobre una cuadrícula de teselas de 16 píxeles, suelo visto desde arriba y paredes y árboles de frente, hierba, caminos de arena y una orilla, casitas con tejas rojas y puertas orientadas hacia abajo, árboles y vallas, un máximo de 16 colores, píxeles cuadrados nítidos sin suavizado, teselas alineadas borde con borde, luz desde arriba a la izquierda y un cuadro de diálogo enmarcado y vacío al pie. Sin texto, otras interfaces, logotipos, rostros ni personajes protegidos por derechos de autor.`

## Notas de código
Muestra las imágenes con `image-rendering: pixelated` y solo a escalas enteras. Dibuja el cuadro de diálogo con `border-image` a partir de un marco de 3 × 3 píxeles para que se estire sin difuminar las esquinas. Construye los mapas con las teselas, edificios y figuras en píxeles de vista cenital de GladOffice. Usa una tipografía de píxeles para nombres y títulos y una sans serif legible para textos largos.
