---
id: academic-paper
dimension: style
name: "Maquetación de artículo académico"
summary: "La página de un artículo científico maquetado: bloque centrado de título y autoría, resumen, secciones numeradas en una serif clásica de libro, dos columnas justificadas, ecuaciones, figuras numeradas con pies y tablas con filetes."
swatch: ["#FFFFFF", "#111111", "#1F4E9C", "#6B6B6B", "#D9D9D9"]
tier: full
source: {"prompt":"0b8f7834"}
---

## Cómo funciona
Compón como un artículo en un sistema tipográfico científico. Usa un título centrado en una serif mayor, un bloque de autoría y afiliación y un resumen breve, sangrado y más pequeño. El cuerpo va en una serif clásica de libro, moderna o de transición y de contraste fino, justificada y a menudo en dos columnas, con secciones y subsecciones numeradas en negrita («1 Introducción», «2.1 Método»). Centra las ecuaciones exentas con su número en el margen derecho y escribe en cursiva las expresiones matemáticas en línea. Para las figuras, usa gráficas de líneas y diagramas simples con ejes negros finos y un pie numerado debajo («Figura 2.»). En las tablas usa solo tres filetes horizontales (superior, medio e inferior) y ninguna línea vertical. Escribe las referencias como una lista numerada en cuerpo menor y las citas como números entre corchetes. Los enlaces y referencias pueden ir en azul discreto; reserva el rojo para un único resultado destacado.

## Textura y composición
Blanco, sobrio y denso, con medianiles estrechos, márgenes exteriores amplios y número de página al pie. Alinea todo con el bloque de texto, sin elementos flotantes.

## Como acento
Toma prestado solo un pie numerado bajo una gráfica de líneas finas o una tabla de tres filetes.

## Evita
Evita las marcas de laboratorios con mucho espacio vacío y fotografías grandes (Instituto de investigación); las retículas asimétricas y los campos rojos (Estilo tipográfico internacional); las fotos grandes y los titulares de gran tamaño en cursiva (Estilo de revista); el cuerpo en sans serif; los cuadros de color, degradados e iconos; los títulos reales de artículos, nombres de autores reales y logotipos reales de revistas científicas.

## Plantilla de prompt de imagen
`Escaneo plano de una página de artículo científico maquetado sobre {subject}: papel blanco, bloque centrado de título, dos columnas justificadas en serif fina de libro dibujadas como líneas desenfocadas e ilegibles, ecuación centrada con número en el margen derecho, gráfica sencilla de líneas con ejes negros finos y pie numerado, tabla de tres filetes horizontales y número de página al pie. Texto como líneas desenfocadas e ilegibles. Sin palabras legibles, sin logotipos, sin personas y sin rostros.`

## Notas de código
Usa una serif de libro con cursivas auténticas y cifras antiguas o alineadas, `text-align: justify` con `hyphens: auto`, columnas CSS para el texto a dos columnas y contadores para numerar secciones, figuras y ecuaciones. Representa las ecuaciones con MathML si se puede. En las tablas usa solo `border-top`, un filete central y `border-bottom`. Prescinde del movimiento o aplica un fundido suave.
