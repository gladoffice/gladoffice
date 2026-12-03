---
id: monochrome-ui
dimension: style
name: "Interfaz monocromática"
summary: "Interfaces solo en negro, blanco y grises: filetes nítidos, controles cuadrados o algo redondeados, jerarquía tipográfica marcada y bloques negros invertidos para destacar, sin color de acento."
swatch: ["#FFFFFF", "#0A0A0A", "#6E6E6E", "#D9D9D9", "#F2F2F2"]
tier: full
source: {"prompt":"9db70284"}
---

## Cómo funciona
No uses ningún matiz: solo blanco, negro y dos o tres grises neutros. Crea jerarquía con la tipografía y el contraste: usa una neogrotesca precisa o una monoespaciada, negrita negra para títulos, gris medio para el texto secundario y bloques invertidos (texto blanco sobre negro) en la acción principal, la pestaña seleccionada o una cifra clave. Organiza la pantalla con filetes de 1px y una retícula estricta en vez de tarjetas y sombras. Los controles son cuadrados o algo redondeados con contorno; rellénalos de negro al pasar el puntero o al seleccionarlos. Si incluyes imágenes, usa fotografías en blanco y negro. Usa negro, grises y patrones de rayas o puntos para distinguir las series de los gráficos. El estilo puede ser claro sobre blanco u oscuro sobre negro, pero siempre monocromático.

## Textura y composición
Nítido, plano y de alto contraste. Alinea todo con una retícula visible de filetes, usa letra grande en un solo elemento clave de cada pantalla y deja el resto pequeño y ordenado.

## Como acento
Toma prestado solo un bloque negro invertido con texto blanco para la acción principal.

## Evita
Evita los colores de acento, indicadores luminosos de color y grises teñidos; los fondos casi negros con degradados luminosos y órbitas (Minimalismo tecnológico oscuro); los contornos negros gruesos con sombras duras desplazadas (Neobrutalismo); los grises suaves sobre blanco papel con poco contraste (Pantalla de tinta electrónica); los campos rojos y los fotomontajes (Estilo tipográfico internacional); las sombras, degradados, desenfoques y formas redondas hinchadas.

## Plantilla de prompt de imagen
`Representación plana y limpia de una interfaz monocromática sobre {subject}: solo negro, blanco y grises neutros, filetes nítidos de 1px sobre una retícula estricta, controles cuadrados con contorno, bloques negros invertidos con formas blancas para destacar, miniaturas de fotos en blanco y negro, series de gráficos con rayas y puntos, contraste alto y ningún color. Texto como formas desenfocadas e ilegibles. Sin palabras legibles, sin logotipos, sin personas y sin rostros.`

## Notas de código
Define una paleta de grises neutros y comprueba que ningún componente aporte su propio color, ni enlaces, ni anillos de foco ni gráficos. Usa bordes de 1px, `border-radius` de 0 a 4 px y ningún `box-shadow`; muestra el foco con un contorno grueso negro o blanco. Usa una neogrotesca o una monoespaciada. Anima con un fundido corto o invierte al instante cuando el puntero pase por encima.
