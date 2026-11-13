---
id: liquid-glass
dimension: style
name: "Vidrio líquido"
summary: "Gruesas cápsulas y lentes de vidrio transparente que curvan y magnifican en sus bordes lo que hay detrás, con brillos claros en el contorno que se desplazan al moverse."
swatch: ["#F3F5F9", "#0F1218", "#2E6BE6", "#F27D52", "#8FD6C8"]
winsBack: [glassmorphism]
finish: [gradient]
tier: full
source: {"prompt":"40f945f6"}
---

## Cómo funciona
Construye paneles, botones y lentes con vidrio grueso y perfectamente transparente: cápsulas redondeadas, círculos y rectángulos suaves. El vidrio curva lo que hay detrás en lugar de desenfocarlo: cerca de cada borde curvo el contenido se magnifica y se estira alrededor de la curva, como a través de una lente o una gota de agua, mientras el centro queda casi sin deformar. Un brillo especular fino y claro recorre el contorno desde una única dirección de luz, una leve sombra interior da grosor al vidrio, que toma un suave tinte de los colores de detrás. El vidrio se coloca sobre fotografías vivas o campos de color para que se vea la refracción. En movimiento, los brillos se deslizan por los contornos, las formas se estiran y se asientan con un vaivén elástico, y las gotas vecinas se funden y se separan.

## Textura y composición
Luminoso, limpio y brillante, iluminado desde un lado. Usa una o dos capas de vidrio sobre una imagen a sangre, nunca pilas de paneles, con mucha imagen a su alrededor. Mantén el texto sobre el vidrio grande y de alto contraste.

## Como acento
Toma solo una cosa: una única cápsula de vidrio transparente con un brillo claro en el contorno sobre una imagen.

## Evita
Tarjetas translúcidas esmeriladas y muy desenfocadas con un borde fino (eso es el glassmorphism), plástico blando extruido (neumorfismo), vidrio sobre blanco liso donde nada muestra la refracción, sombras proyectadas pesadas, manchas de morado a azul como único contenido detrás del vidrio, texto de bajo contraste sobre vidrio, cromo biselado esqueuomórfico.

## Plantilla de prompt de imagen
`Render de vidrio líquido que muestra {subject}: gruesas lentes de vidrio perfectamente transparente y cápsulas redondeadas sobre el tema, que lo curvan y magnifican cerca de sus bordes curvos como gotas de agua, casi sin desenfoque, brillos especulares finos y claros a lo largo de los contornos, sombras interiores suaves, colores vivos vistos a través del vidrio, luz limpia y clara desde un lado. Sin texto, sin logotipos, sin texto de interfaz, sin personas, sin rostros.`

## Notas de código
Usa poco o ningún desenfoque con `backdrop-filter`, un filtro de desplazamiento SVG (`feDisplacementMap`) para la refracción de los bordes donde se admita, un brillo blanco interior y un borde en degradado, y cápsulas completas o radios grandes. Anima los brillos y los cambios de tamaño con una curva elástica; para movimiento reducido y navegadores sin el filtro, recurre a vidrio transparente solo con el brillo del contorno. Combínalo con una neogrotesca limpia para títulos y texto.
