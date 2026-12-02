---
id: kinetic-type
dimension: style
name: "Tipografía cinética"
summary: "Tipografía que se mueve: palabras enormes y gruesas que se deslizan, se estiran, giran, cambian de tamaño y se sustituyen letra a letra al compás de un ritmo, sobre fondos planos de dos o tres colores intensos."
swatch: ["#F4F1EA", "#111111", "#FF4A1C", "#2F5BFF", "#FFD23F"]
tier: full
source: {"prompt":"ffe4b4ab"}
---

## Cómo funciona
Las palabras son la imagen. Pon unas pocas palabras muy grandes en una sans serif pesada o expandida, a menudo en mayúsculas, de borde a borde, y ponlas en movimiento: deja caer las letras de una en una, haz entrar las palabras de lado para que empujen a las anteriores, estira, comprime o gira las líneas en pasos de 90°, amplíalas hasta ocupar la pantalla y corta a la palabra siguiente. Sigue un pulso: entradas rápidas, una pausa corta para leer cada palabra y una salida nítida. Usa dos o tres colores planos intensos e intercambia al ritmo los colores del fondo y del texto. Son habituales las repeticiones, las líneas apiladas y las versiones en contorno y rellenas de la misma palabra. En un fotograma fijo, captura la tipografía en pleno movimiento: recortada, inclinada, superpuesta o desenfocada en la dirección del movimiento.

## Textura y composición
Plano, gráfico y contundente. Usa pocas palabras por pantalla, grandes y muy juntas, sobre una retícula con alineaciones marcadas. Prescinde de los adornos pequeños: la tipografía sostiene el diseño.

## Como acento
Toma prestado solo un título cuyas letras entren de una en una con un breve escalonamiento.

## Evita
Evita las esculturas físicas en movimiento, varillas y tiras superpuestas (Arte cinético); las retículas estáticas y serenas de letra pequeña (Estilo tipográfico internacional); las letras dibujadas a mano (Lettering a mano); los errores digitales y los píxeles rotos (Arte glitch); las frases largas en pantalla, las fuentes delgadas o de escritura, el movimiento tan rápido que no permita leer las palabras y más de tres colores.

## Plantilla de prompt de imagen
`Encuadre de tipografía cinética contundente sobre {subject}: grandes formas de letras sans serif de trazo pesado captadas en pleno movimiento, recortadas en los bordes, inclinadas, estiradas y superpuestas, con desenfoque en la dirección del movimiento, formas repetidas en contorno y rellenas, dos o tres colores planos intensos con una división de color marcada. Letras como formas gráficas abstractas sin palabras legibles. Sin logotipos, sin personas y sin rostros.`

## Notas de código
Divide los títulos en palabras y letras (elementos span con copias `aria-hidden` y el texto completo conservado para tecnologías de asistencia) y anima `transform` y `opacity` con un breve escalonamiento. Las entradas de la primera vista terminan en un máximo de 1.5 s; las secuencias ligadas al desplazamiento pueden aumentar, reducir o deslizar las palabras conforme se recorre la página. Usa fuentes sans serif pesadas o expandidas y `font-variation-settings` para cambiar peso o ancho cuando la fuente lo permita. Si se prefiere reducir el movimiento, muestra todas las palabras directamente en su estado final.
