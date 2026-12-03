---
id: e-ink
dimension: style
name: "Pantalla de tinta electrónica"
summary: "El aspecto de una pantalla de papel electrónico: fondo mate de blanco papel, texto gris suave e imágenes en unos pocos niveles de gris, poco contraste, ningún color y leves rastros de la página anterior."
swatch: ["#E9E8E3", "#B8B7B2", "#7A7975", "#3E3E3B", "#1F1F1D"]
tier: full
source: {"prompt":"7e85b397"}
---

## Cómo funciona
Coloca todo sobre un fondo mate de blanco papel, algo cálido y sin brillo. Usa un gris carbón oscuro en lugar de negro para el texto, con una serif sobria de libro o una sans serif sencilla, en tamaños cómodos de lectura y con márgenes amplios como los de una página. Convierte las imágenes a unos pocos niveles de gris (alrededor de dieciséis), atenúa un poco el contraste y aplica un tramado ordenado fino en las zonas uniformes. No uses ningún color: establece la jerarquía con el tamaño, el peso, los filetes y los paneles grises. Bajo la página actual puede quedar una tenue imagen residual, con líneas y formas anteriores en gris claro. Usa controles de contorno sencillo y texto subrayado, como en un lector o un cartel de papel electrónico.

## Textura y composición
Mate, sereno y con poco contraste. Usa una página de una sola columna con números de página, encabezados corridos o una línea fina de progreso, y paneles sencillos con marco para un estado o una lista. Los cambios son escalonados, nunca fundidos suaves: la página da un destello y aparece la nueva.

## Como acento
Toma prestados solo un panel blanco papel con texto gris carbón y una imagen tramada en escala de grises.

## Evita
Evita el negro puro sobre blanco puro y otros acabados de pantalla de alto contraste (Interfaz monocromática); los píxeles solo en blanco y negro (Tramado de 1 bit); la retroiluminación brillante, los degradados, las sombras, las superficies brillantes y el color; las transiciones animadas suaves y los dígitos de siete segmentos (Pantalla LCD de segmentos).

## Plantilla de prompt de imagen
`Imagen de {subject} en una pantalla de papel electrónico: fondo mate blanco papel, gris carbón suave y solo unos pocos niveles de gris, poco contraste, tramado ordenado fino en áreas uniformes, tonos ligeramente aplanados, sin brillo de retroiluminación, leve rastro de una imagen anterior y ambiente sereno. Sin color, sin texto, sin logotipos, sin personas y sin rostros.`

## Notas de código
Usa un fondo cercano a `#E9E8E3` y un texto cercano a `#2B2B29`, siempre en grises neutros. Convierte las imágenes con un filtro en escala de grises y contraste reducido (`filter: grayscale(1) contrast(0.85)`) o posterízalas a dieciséis niveles. Usa temporización con `steps()` o prescinde de las animaciones. Un cambio de página puede dar un solo destello a gris claro. Evita `box-shadow` y los degradados.
