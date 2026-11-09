---
id: photo-bw
dimension: style
name: "Documental en blanco y negro"
summary: "Fotografías de copia de plata con grano, luz disponible, negros auténticos y una franqueza sencilla."
swatch: ["#F4F4F2", "#141414", "#5C5C5C", "#A3A3A3"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"ab7c0702"}
---

## Cómo funciona
Fotografía solo con la luz disponible e imprime en blanco y negro con gama tonal completa: negros auténticos, blancos limpios y al menos cinco grises distintos entre ellos. El grano debe ser visible y uniforme, como en película de alta sensibilidad. La imagen documenta lo que hay; no arregles nada para embellecerlo ni elimines nada con retoques.

## Textura y composición
Encuadra a la altura de los ojos o ligeramente por encima, como un testigo. Separa el motivo del fondo con luces y sombras intensas en vez de color. Deja espacio en un lado, en una zona más oscura o lisa, para el texto. Mantén las verticales rectas salvo que el ángulo forme parte de la historia. Una pequeña fuente de luz, como una puerta o ventana, da peso a la imagen.

## Como acento
Toma solo el tratamiento monocromo de gama completa y grano visible para una o dos imágenes secundarias.

## Evita
Virados sepia o azules, halos HDR, medios tonos grises planos sin negro auténtico, bordes falsos de película, ruido digital que imite grano y poses preparadas.

## Plantilla de prompt de imagen
`Fotografía documental en blanco y negro de {subject}, aspecto de copia en gelatina de plata, negros profundos y blancos brillantes, grano de película visible, solo luz disponible, tranquila y honesta. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Las fotografías deben ser imágenes ráster; convierte fuentes de color con `filter: grayscale(1) contrast(1.1)` solo si no hay un original monocromo auténtico. Usa fondo blanco o gris muy claro y texto casi negro, y deja que las fotos aporten toda la tonalidad. Evita añadir acentos de color; si hace falta uno, usa una única tinta apagada.
