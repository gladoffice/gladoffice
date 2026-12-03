---
id: magic-circle
dimension: style
name: "Geometría de círculo mágico"
summary: "Diagramas esotéricos dibujados con compás y regla: círculos concéntricos, polígonos inscritos y figuras estrelladas, anillos de glifos inventados y líneas radiales finas, en oro o marfil sobre colores nocturnos profundos."
swatch: ["#0E0B14", "#E9DFC7", "#C9A44C", "#6B4FA0", "#8C2F39"]
tier: full
source: {"prompt":"dcfaf0f0"}
---

## Cómo funciona
Construye el diseño con diagramas geométricos precisos, como los manuscritos esotéricos antiguos y los grimorios fantásticos. Parte de círculos concéntricos, divídelos con triángulos, cuadrados, hexágonos y estrellas poligonales de siete u ocho puntas inscritos, y coloca entre ellos anillos de glifos pequeños inventados, puntos y marcas. Añade líneas radiales, lunas crecientes, planetas pequeños en órbita, ojos de luz y constelaciones punteadas. Dibuja líneas finas y uniformes, como a pluma con compás y regla, en oro antiguo o marfil sobre un fondo nocturno violeta casi negro, índigo o rojo oscuro. Usa mayúsculas de aspecto grabado o una serif clásica de trazo nítido bien espaciada, a veces en círculo.

## Textura y composición
Oscuro, preciso y simétrico. Centra un diagrama grande o enmarca la página con un círculo y diagramas en las esquinas. Puedes añadir textura de pergamino, polvo estelar sutil y un desgaste leve de las líneas; conserva la geometría exacta.

## Como acento
Toma prestado solo un círculo de línea fina con un anillo de glifos pequeños alrededor de un encabezado.

## Evita
Evita las hierbas secas, velas y frascos de pociones en un cuarto acogedor (Brujería acogedora); las montañas pintadas y los paisajes de magia luminosa (Fantasía épica); los rayos de sol y las formas escalonadas sobre campos de color (Art déco); los símbolos de religiones o grupos reales, las cruces y los pentagramas invertidos, la violencia gráfica y las calaveras; las palabras legibles o alfabetos reales en los anillos de glifos; la geometría irregular, temblorosa o abocetada a mano y los colores de neón.

## Plantilla de prompt de imagen
`Diagrama geométrico esotérico de {subject}: círculos concéntricos, triángulos, cuadrados y polígonos estrellados inscritos, anillos de glifos pequeños inventados y marcas, líneas radiales, lunas crecientes y planetas pequeños en órbita, líneas precisas y finas de oro antiguo y marfil como trazadas con compás y regla, fondo violeta casi negro con polvo estelar tenue y composición simétrica. Glifos inventados e ilegibles. Sin símbolos religiosos reales, sin texto, sin logotipos, sin personas y sin rostros.`

## Notas de código
Dibuja los diagramas como SVG con círculos, estrellas `<polygon>` y anillos de texto o glifos en un `<textPath>` circular. Mantén trazos finos (1 a 1.5 px) con el color asignado al oro o marfil. Combina mayúsculas de aspecto grabado o una serif nítida para los títulos con una serif sobria en el texto. Anima una rotación lenta de anillos en sentidos opuestos y el trazado progresivo de las líneas. Si se prefiere reducir el movimiento, muestra el diagrama terminado.
