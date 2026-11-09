---
id: xerox-zine
dimension: style
name: "Fanzine fotocopiado"
summary: "Tóner de alto contraste, motas y bordes de recorte y pegado, hecho rápido y barato en una fotocopiadora."
swatch: ["#F2F2EE", "#0A0A0A", "#8C8C8C", "#D7262E"]
winsBack: [pure-black]
finish: [matte]
tier: full
source: {"prompt":"0d38dd54"}
---

## Cómo funciona
Todo parece fotocopiado: tóner negro sobre papel blanco barato, con los medios tonos aplastados hasta negro o blanco. Las imágenes se recortan con tijeras y se pegan, por lo que los bordes quedan visibles y algo torcidos. El ruido de la fotocopiadora añade motas, rayas y bordes oscuros difusos donde la tapa quedó abierta. Combina piezas de distintas fuentes a diferentes escalas.

## Textura y composición
El contraste es extremo y las texturas son ásperas. Superpón piezas ligeramente inclinadas y deja visibles las sombras de cinta o pegamento en los bordes. Llena densamente un lado y deja el otro casi blanco para el texto, colocado como si estuviera mecanografiado o pegado. Una sola forma roja parecida a un sello puede ser el único color. Repite una imagen en dos tamaños o fotocópiala dos veces para que la segunda generación sea más oscura y áspera; esa degradación forma parte de su encanto.

## Como acento
Toma solo una franja de textura de tóner moteado o un borde de papel recortado.

## Evita
Degradados suaves, formas vectoriales limpias, pleno color, texto legible dentro de las imágenes y collage digital pulido.

## Plantilla de prompt de imagen
`Página de fanzine fotocopiado que muestra {subject}: textura de tóner en blanco y negro de alto contraste, motas y rayas, bordes de recortar y pegar en ligeros ángulos, papel blanco barato. Sin texto legible, sin logotipos, sin personas, sin rostros.`

## Notas de código
Las imágenes deben ser mapas de bits. En la interfaz usa negro puro y blanco roto, bloques recortados girados con `transform: rotate(-1deg)` y una superposición de mapa de bits con motas de tóner. Encaja una tipografía de máquina de escribir o una grotesca condensada; usa como máximo un acento rojo.
