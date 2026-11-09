---
id: point-cloud
dimension: style
name: "Escaneo de nube de puntos"
summary: "Millones de puntos escaneados delinean las superficies del motivo, huecas y con lagunas, flotando en un vacío oscuro."
swatch: ["#0B0D12", "#2D6CDF", "#3FC1A5", "#F2D541", "#E9EEF2"]
winsBack: []
finish: [matte]
tier: short
source: {"prompt":"f3ec5570"}
---

## Cómo funciona
Construye cada superficie con puntos redondos diminutos, lo bastante densos para reconocer la forma y lo bastante dispersos para ver el lado opuesto a través de ellos. Conserva lo que produce un escáner real: huecos donde algo obstruyó la vista, bordes irregulares, unos pocos puntos sueltos y anillos de escaneo en el suelo. Colorea los puntos según la altura con una sola rampa de azul a amarillo, o con el color real muestreado. Haz flotar el motivo en un vacío casi negro, visto de tres cuartos.

## Como acento
Toma solo una nube dispersa de puntos de colores que se desvanezca en los bordes.

## Evita
Superficies sólidas sombreadas, espaciado perfectamente uniforme, líneas luminosas entre los puntos, paletas solo de cian.

## Plantilla de prompt de imagen
`Escaneo 3D de nube de puntos de {subject}: millones de diminutos puntos muestreados de las superficies por un escáner láser, superficies huecas y ligeramente translúcidas, zonas ausentes donde el escáner no pudo ver, unos pocos puntos sueltos, color asignado según la altura de azul a amarillo, flotando en un vacío oscuro, vista de tres cuartos. Sin texto, sin logotipos, sin rostros.`
