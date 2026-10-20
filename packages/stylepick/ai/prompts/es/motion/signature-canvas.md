---
id: signature-canvas
dimension: motion
name: "Canvas 2D"
summary: "Partículas, física o dibujo generativo en un canvas 2D."
---

## Cómo usarlo
Usa un canvas 2D para partículas, física sencilla o patrones generativos, controlados por requestAnimationFrame y un generador aleatorio con semilla. Mantén razonable la cantidad de partículas en teléfonos y detén el bucle fuera de pantalla. Ajusta el canvas a su contenedor y limita la relación de píxeles a 2.

## Evita
Aleatoriedad sin semilla, uso de CPU sin fin, texto en canvas sin equivalente en el DOM.
