---
id: glitch
dimension: style
name: "Arte glitch"
summary: "Canales RGB separados, pixel sorting, bloques corruptos y líneas de barrido: una señal rota convertida en belleza."
swatch: ["#0B0B12", "#F2F2F2", "#FF2E63", "#08D9D6", "#7A5CFF"]
winsBack: [cyan-neon-on-black]
finish: [matte]
tier: full
source: {"prompt":"306e6f00"}
---

## Cómo funciona
Parte de una imagen clara del sujeto y corrompe sus datos a propósito. Desplaza unos píxeles entre sí los canales rojo, verde y azul para crear franjas de color en los bordes. Arrastra bandas horizontales mediante pixel sorting. Sustituye rectángulos por bloques desplazados o repetidos, como en un archivo de vídeo dañado. Superpón líneas finas de barrido. El sujeto debe seguir siendo reconocible bajo el daño.

## Textura y composición
El daño funciona mejor en bandas: unas pocas franjas horizontales muy distorsionadas con zonas tranquilas entre ellas. Mantén oscuro el fondo para que brillen los bordes de color. Deja intacta una forma contundente como ancla. Coloca el texto en una banda tranquila y sin distorsión a la izquierda. Elige dos colores de acento para los bordes de los canales y desatura todo lo demás, de modo que el daño se perciba como deliberado y no como ruido.

## Como acento
Toma solo un borde con separación RGB en un título o una imagen, aplicado una sola vez.

## Evita
Distorsionarlo todo hasta que desaparezca el sujeto, texto legible en la zona corrupta, ruido aleatorio sin estructura, parpadeo animado constante.

## Plantilla de prompt de imagen
`Arte glitch digital de {subject}: división de canales RGB, ordenación horizontal de píxeles, bloques de datamosh y finas líneas de barrido sobre una imagen reconocible, fondo oscuro, algunas bandas tranquilas sin distorsión. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Las imágenes principales van en archivos ráster generados. Los efectos pequeños pueden hacerse con CSS: capas de texto duplicadas, desplazadas 2 px en cian y magenta con `mix-blend-mode: screen`. Nunca animes parpadeos de forma predeterminada; respeta la preferencia de reducir el movimiento. La tipografía monoespaciada se permite para datos, no como decoración.
