---
id: microscopy
dimension: style
name: "Microscopía óptica"
summary: "Vista al microscopio óptico de células, cristales y diatomeas en un campo circular o a cuadro completo, con colorantes fluorescentes sobre negro o tinción rosa y violeta sobre blanco, barra de escala y rótulos finos."
swatch: ["#0B0F14", "#E9F2EE", "#2FD48A", "#E0489B", "#3E7BE8"]
tier: full
source: {"prompt":"95f6ff98"}
---

## Cómo funciona
Reproducir la vista de un microscopio óptico y elegir una sola modalidad para cada pieza. En fluorescencia, mostrar estructuras finas que brillen sobre un fondo negro y asignar cada colorante a una estructura, con núcleos azules, fibras verdes y membranas magenta. En campo claro, mostrar un corte fino teñido de rosa, violeta o verde azulado sobre un fondo blanco iluminado, con paredes celulares, vasos y núcleos en hileras bien definidas. Incluir también, cuando corresponda, cristales bajo luz polarizada o diatomeas de aspecto vítreo. Presentar la imagen como una sección óptica plana, con un solo plano nítido y un resplandor difuso por encima y por debajo. Enmarcar la imagen en el campo circular del ocular o extenderla a toda la página.

## Textura y composición
Mantener la verosimilitud biológica, con células de tamaño similar y muy juntas en un mismo tejido. Usar el campo circular como forma principal de la composición, con una barra de escala blanca y fina en una esquina de la página y líneas de llamada finas hacia rótulos breves. Dejar zonas amplias en blanco o negro.

## Como acento
Usar solo un campo circular con barra de escala o un borde de células muy juntas.

## Evita
Evitar el relieve gris con bordes luminosos (Micrografía electrónica de barrido), los patrones generados de apariencia celular sin base biológica (Celdas de Voronói, Patrones de reacción-difusión), las hélices de ADN luminosas, los virus esféricos con espículas, los modelos moleculares azules, los rostros o los ojos dentro de las células, todos los colorantes a máxima intensidad a la vez, las imágenes decorativas de microscopios y los rótulos que identifican mal las estructuras.

## Plantilla de prompt de imagen
`Micrografía óptica de {subject}, en una sección óptica fina vista al microscopio, con células verosímiles de paredes visibles y un núcleo por célula, muy juntas en el tejido. Colorantes fluorescentes verde, magenta y azul sobre un fondo negro, o corte teñido de rosa y violeta sobre un fondo de luz blanca. Un solo plano focal nítido con un resplandor difuso detrás y campo visual circular. Sin texto, sin barra de escala, sin rótulos, sin logotipos, sin hélices de ADN ni rostros.`

## Notas de código
Recortar las imágenes con máscaras circulares, componer la barra de escala como una línea lisa blanca o negra con su longitud indicada en cuerpo pequeño y dibujar líneas de llamada de un píxel. Combinar una grotesca de trazo preciso con una monoespaciada para las medidas. En la animación, enfocar la imagen poco a poco y desplazar suavemente el campo como al mover el portaobjetos. Con el movimiento reducido activado, mostrar el campo ya enfocado.
