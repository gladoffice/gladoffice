---
id: silent-film
dimension: style
name: "Cine mudo"
summary: "Cine de las décadas de 1910 y 1920, con fotogramas en blanco y negro teñidos en sepia o en otro tono único, planos con iris, polvo, rayas, parpadeo e intertítulos ornamentados."
swatch: ["#17130F", "#F2E7D0", "#C08F4F", "#5F8296", "#8A7559"]
tier: full
source: {"prompt":"626cc884"}
---

## Cómo funciona
Dar a cada imagen el aspecto de un fotograma de una copia de proyección de las décadas de 1910 o 1920. Usar una fotografía en blanco y negro con una gama amplia de grises suaves, tomada con cámara fija a la altura de los ojos y luz uniforme. Teñir toda la escena de un solo color, ámbar o sepia para el día y los interiores, y azul para la noche. Enmarcar el plano principal con un iris, un círculo negro de bordes difusos que se abre o se cierra sobre el motivo. Colocar el texto entre las imágenes, en intertítulos sobre cartelas casi negras con letras color crema centradas y un marco ornamental fino con volutas.

## Textura y composición
Mostrar el desgaste de una copia muy proyectada con grano fino, unas pocas rayas verticales, polvo, exposición irregular en los bordes y esquinas redondeadas. Componer en formato 4:3 como en un pequeño escenario, con el motivo entero a la vista. Mantener el desgaste leve.

## Como acento
Tomar como único acento un intertítulo ornamentado entre secciones o un iris que se cierre sobre una imagen.

## Evita
Evitar las sombras negras duras, las persianas de lamas y las calles mojadas de noche (Cine negro), las placas de estudio estáticas con reflejos metálicos (Daguerrotipo, Ferrotipo), la coloración a mano con varios tonos en una misma imagen, los personajes de dibujos animados (Animación rubber hose), la geometría dorada sobre laca negra (Art déco), el texto superpuesto, las claquetas, las tiras de película, las palomitas, el deterioro que oculta el motivo y los actores o películas reales.

## Plantilla de prompt de imagen
`Fotograma de una copia de cine mudo de la década de 1920 que muestra {subject}. Fotografía en blanco y negro con grises ortocromáticos suaves, teñida en un solo tono sepia o azul. Cámara fija a la altura de los ojos, luz teatral uniforme, iris negro de bordes difusos alrededor de la escena, grano fino, unas pocas rayas verticales y motas de polvo, exposición ligeramente irregular y esquinas redondeadas. Sin texto, sin cartelas de intertítulo, sin logotipos, sin actores reales ni rostros.`

## Notas de código
Componer los títulos y las citas como intertítulos sobre un panel casi negro, con texto color crema centrado, un marco doble de líneas muy finas y pequeñas volutas en SVG en las esquinas. Superponer una capa sepia o azul en modo de fusión a la imagen en escala de grises y añadir un iris con una máscara de degradado radial. Para los títulos, combinar una serif de estilo antiguo ornamentada o una serif de principios del siglo XX con una serif de estilo antiguo legible para el texto. En la animación, abrir la imagen con un iris y hacer aparecer después la cartela con un fundido. Limitar el parpadeo a una leve variación de luminosidad. Con el movimiento reducido activado, mostrar el iris abierto y suprimir el parpadeo.
