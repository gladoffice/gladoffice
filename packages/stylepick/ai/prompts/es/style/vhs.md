---
id: vhs
dimension: style
name: "Video doméstico en VHS"
summary: "Un fotograma de una cinta doméstica de las décadas de 1980 y 1990: imagen suave de baja resolución, colores corridos hacia los lados, ruido de seguimiento en el borde inferior, colores cálidos deslavados e indicadores en pantalla de trazo cuadriculado."
swatch: ["#EDE6D6", "#1C1B22", "#C8483E", "#3C8DBC", "#E7B84A"]
tier: full
source: {"prompt":"ed291b4e"}
---

## Cómo funciona
Haz que todo parezca grabado en una cinta de video doméstica y reproducido en un televisor. La imagen es suave y de baja resolución: los rojos y azules se corren un poco a la derecha de los bordes y hay un leve desfase entre canales de color. Una banda de ruido de seguimiento oscila en el borde inferior, el fotograma tiembla un poco y aparecen líneas horizontales finas y grano. Los colores son cálidos y deslavados, con luces cremosas, negros levantados y leves dominantes verdes o magenta. Graba a mano momentos cotidianos, como una mesa de cumpleaños o una playa, con encuadres imperfectos. Usa indicadores cuadriculados, blancos o verdes, en tipografía de píxeles o monoespaciada, con símbolos de reproducción y grabación.

## Textura y composición
Suave, cálido y nostálgico. Encuadra a 4:3 con bandas verticales oscuras, o deja que el ruido llegue de borde a borde. Pon unas pocas palabras al estilo de los indicadores en un rincón, nunca atravesando la imagen.

## Como acento
Toma prestada solo una banda de ruido de seguimiento con un indicador cuadriculado de reproducción en un rincón.

## Evita
Evita la inquietud, las amenazas y los elementos perturbadores ocultos en el encuadre (Terror analógico); el tubo curvo, los puntos de fósforo y el cristal de pantalla (Pantalla CRT); los bloques digitales, la ordenación de píxeles y el datamoshing (Arte glitch); el grano con detalles nítidos (fotografía en película); la nitidez moderna y limpia, el neón ciberpunk, los logotipos reales de cadenas o marcas y las marcas de tiempo ficticias legibles en las imágenes.

## Plantilla de prompt de imagen
`Fotograma de una cinta de video doméstica de la década de 1980 o 1990 con {subject}: imagen suave de baja resolución, colores ligeramente corridos hacia los lados, desfase cromático, banda de ruido de seguimiento oscilante en el borde inferior, líneas horizontales finas y grano, tonos cálidos deslavados con negros levantados y una leve dominante, encuadre de cámara en mano algo inclinado, sensación de formato 4:3. Sin texto, sin marcas de tiempo, sin logotipos y sin rostros.`

## Notas de código
Superpón una textura de ruido y líneas horizontales repetidas sobre las imágenes, añade un pequeño desplazamiento lateral rojo y azul con `text-shadow` o capas duplicadas y anima una banda de seguimiento que suba desde el borde inferior a saltos breves e irregulares. Usa tipografía de píxeles o monoespaciada en los indicadores en pantalla. En movimiento, usa cortes secos y haz que la imagen tiemble uno o dos píxeles. Si se prefiere reducir el movimiento, conserva el ruido estático y quita el temblor.
