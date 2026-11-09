---
id: neo-brutalism
dimension: style
name: "Neobrutalismo"
summary: "Contornos negros gruesos, sombras duras desplazadas y bloques planos saturados, llamativos y directos."
swatch: ["#FFFDF5", "#111111", "#FF6B35", "#4ECDC4", "#FFE66D"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"8d70713f"}
---

## Cómo funciona
Dibuja cada objeto con un contorno negro grueso y rellénalo con un solo color plano y saturado. Da a cada forma una sombra dura, sin desenfoque, desplazada y de negro sólido, normalmente hacia abajo y a la derecha. Haz las formas sencillas y algo torpes a propósito, como hechas deprisa con un marcador y una regla. Usa varios colores a la vez, vivos y sin moderación.

## Textura y composición
No uses textura ni degradado. Apila y superpón las formas con sus sombras para que la profundidad se lea como capas de pegatinas. Usa proporciones macizas y algo sobredimensionadas. Alinea los elementos a una cuadrícula evidente, pero deja que uno se incline o se salga. Reserva a la izquierda una zona lisa de blanco roto o de un solo color para el texto, enmarcada por el mismo contorno grueso. Mantén idénticos los desplazamientos de las sombras en todas partes para dar coherencia al sistema.

## Como acento
Toma solo una tarjeta de contorno grueso con una sombra dura desplazada.

## Evita
Sombras suaves y difuminadas, degradados, líneas finas y elegantes, colores apagados, suavidad redondeada en tonos pastel.

## Plantilla de prompt de imagen
`Ilustración neobrutalista de {subject}: gruesos contornos negros, duras sombras negras desplazadas, bloques de color plano saturado, formas simples algo torpes, fondo blanco roto. Sin texto, sin logotipos, sin personas, sin rostros.`

## Notas de código
Constrúyelo directamente en CSS y SVG: `border: 3px solid #111`, `box-shadow: 4px 4px 0 #111`, rellenos planos, sin radio de esquina o con uno pequeño. Haz las ilustraciones en SVG con menos de 40 formas y compruébalas tras renderizarlas. Usa una tipografía grotesca de títulos de peso grueso y mantén el mismo desplazamiento en cada componente.
