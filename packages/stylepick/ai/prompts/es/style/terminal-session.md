---
id: terminal-session
dimension: style
name: "Sesión de terminal"
summary: "Una sesión de línea de comandos como recurso de diseño: ventana oscura con texto monoespaciado, indicadores, comandos y resultados, un cursor de bloque parpadeante, paneles trazados con caracteres de recuadro y pocos colores de señalización."
swatch: ["#0C0F0A", "#C9D1C3", "#4BE36A", "#E5B842", "#5FA8D3"]
tier: full
source: {"prompt":"ca40c886"}
---

## Cómo funciona
Organiza todo como una terminal de texto: ventana oscura, una sola tipografía monoespaciada de un tamaño y peso y una cuadrícula fija de caracteres. Presenta el contenido como una sesión: un indicador con una ruta o un signo de dólar, un comando breve y su salida en columnas alineadas, listas, barras de progreso hechas con caracteres de bloque y líneas de estado. Sobre gris oscuro o negro usa pocos colores de señalización: verde para éxito e indicadores, ámbar para advertencias, azul o cian para rutas y enlaces, rojo solo para errores y gris claro para el texto general. Dibuja paneles y tablas con caracteres de recuadro. El cursor de bloque parpadea al final de la última línea. Los títulos son líneas en mayúsculas, comentarios o una franja mayor de caracteres de bloque.

## Textura y composición
Plano, nítido y mate, sin brillo ni curvatura. Usa una ventana con una barra de título muy fina o sin ella, una columna de texto alineada a la izquierda y mucho espacio oscuro debajo del último indicador. Limita las líneas a 80 caracteres como máximo.

## Como acento
Toma prestada solo una línea con el indicador de la terminal con un cursor de bloque parpadeante en tipografía monoespaciada.

## Evita
Evita las imágenes dibujadas con caracteres (Arte ASCII); el tubo de vidrio curvo con líneas de barrido, halos y puntos de fósforo (Pantalla CRT); las páginas oscuras de producto con degradados y órbitas luminosas (Minimalismo tecnológico oscuro); más de cuatro colores de señalización; las fuentes proporcionales; los nombres reales de productos, credenciales, claves o rutas privadas; y los bloques extensos e ilegibles de código ficticio.

## Plantilla de prompt de imagen
`Vista frontal de una sesión de terminal de línea de comandos sobre {subject}: ventana oscura, texto nítido y monoespaciado en gris claro, indicadores verdes, acentos ámbar y cian, columnas de resultados alineadas, paneles trazados con caracteres de recuadro y un cursor de bloque al final, sin curvatura ni resplandor. El texto se ve como líneas monoespaciadas desenfocadas e ilegibles. Sin palabras legibles, sin logotipos, sin personas y sin rostros.`

## Notas de código
Usa una sola familia monoespaciada, unidades `ch` para anchos, `white-space: pre` en los bloques de salida y caracteres de recuadro en los paneles. Revela las líneas con un efecto de escritura, mediante una animación del ancho con `steps()` o añadiendo caracteres uno a uno, y haz que el cursor parpadee a unos 1 Hz. Mantén el texto real y seleccionable. Si se prefiere reducir el movimiento, muestra la sesión terminada de inmediato con un cursor estático.
