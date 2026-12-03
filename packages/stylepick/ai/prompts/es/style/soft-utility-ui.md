---
id: soft-utility-ui
dimension: style
name: "Interfaz funcional de bordes suaves"
summary: "Interfaces amables de aplicaciones de uso cotidiano: lienzo gris claro, tarjetas blancas con esquinas muy redondeadas, cifras grandes y gruesas, botones en forma de cápsula, iconos sencillos rellenos y uno o dos colores de acento suaves."
swatch: ["#F1F2F4", "#1C1E22", "#4C6FFF", "#FF8A65", "#8BD3B5"]
tier: full
source: {"prompt":"17afbabd"}
---

## Cómo funciona
Diseña como una aplicación móvil práctica para tareas diarias: lienzo gris claro y contenido en tarjetas blancas de esquinas muy redondeadas (unos 20 a 28 px en el teléfono), con sombra muy suave o sin ella. Da a cada tarjeta una sola función: un número grande en negrita o un título corto, una etiqueta gris pequeña, un anillo de progreso o una barra sencilla y un botón en forma de cápsula. Usa una sans serif de formas redondeadas o una geométrica amable, en negrita para cifras y títulos y regular para etiquetas, con saltos de tamaño claros. Pon iconos sencillos rellenos en círculos pequeños con un toque de color. Un acento principal azul o violeta claro señala las acciones; uno o dos secundarios suaves identifican categorías. Usa listas de filas espaciadas con un icono al principio y un chevrón, y una barra de pestañas inferior con cuatro o cinco iconos.

## Textura y composición
Plano, suave y ordenado, con amplio relleno dentro de las tarjetas y separación uniforme entre ellas. Apila las tarjetas en una sola columna en el teléfono y en dos o tres en pantallas más anchas. Cada área táctil es de al menos 44 px.

## Como acento
Toma prestada solo una tarjeta blanca redondeada con un número grande en negrita, una etiqueta pequeña y un botón en forma de cápsula.

## Evita
Evita las formas que sobresalen del fondo gracias a dos sombras, una clara y otra oscura (Neumorfismo); el mosaico de piezas de muchos tamaños (Retícula bento); los paneles translúcidos esmerilados (Glassmorfismo); las hojas de papel superpuestas con sombras nítidas (Material Design); las baldosas de color con bordes duros y sin separación (Interfaz plana de mosaicos); el texto gris fino, las tablas densas, los degradados por todas partes y las ilustraciones decorativas.

## Plantilla de prompt de imagen
`Representación plana y limpia de una interfaz de aplicación móvil amable sobre {subject}: lienzo gris claro, tarjetas blancas de esquinas muy redondeadas y sombras muy suaves, cifras grandes y gruesas en forma de manchas desenfocadas, anillos de progreso y barras sencillas, botones en forma de cápsula, iconos pequeños rellenos dentro de círculos teñidos, un acento azul claro y otro suave coral o menta y espacios amplios. Texto como formas borrosas e ilegibles. Sin palabras legibles, sin logotipos, sin personas y sin rostros.`

## Notas de código
Usa un fondo gris con tarjetas blancas (`border-radius` de 20 a 28 px), con un `box-shadow` suave con una opacidad del 2% al 6% o sin sombra. Elige una tipografía geométrica redondeada sin remates con cifras tabulares. Los botones son cápsulas completas de al menos 44 px de alto. Anima los toques con un rebote rápido y suave y la entrada de tarjetas con una breve subida.
