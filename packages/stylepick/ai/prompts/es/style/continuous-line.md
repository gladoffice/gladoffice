---
id: continuous-line
dimension: style
name: "Línea continua"
summary: "Una línea ininterrumpida de grosor uniforme dibuja todo el sujeto, a veces sobre una forma plana de color suave."
swatch: ["#FAF8F3", "#1A1A1A", "#E8B4A0", "#9DB7C9"]
winsBack: ["svg-illustration"]
finish: [matte]
tier: short
source: {"prompt":"7dce1eb8"}
---

## Cómo funciona
Dibuja todo el sujeto con una línea ininterrumpida de grosor uniforme sin levantar el trazo: vuelve sobre los bordes, hace bucles en las articulaciones y se cruza cuando haga falta. Reduce los giros y deja algunas formas abiertas. Usa una línea casi negra sobre blanco roto, con una o dos formas planas de color suave detrás, ligeramente desregistradas. En SVG, usa un solo trazado, un grosor de 1,5 a 2,5 px y extremos redondeados; compruébalo con svgQualityGate después de renderizar.

## Como acento
Toma solo una línea ininterrumpida que dibuje un único objeto.

## Evita
Trazos interrumpidos o reiniciados, grosor variable, sombreado o rayado y tantos bucles que se convierta en un garabato.

## Plantilla de prompt de imagen
`Dibujo de {subject} en una sola línea continua: una línea ininterrumpida casi negra y de grosor uniforme describe cada forma sin levantar el bolígrafo, minimalista y juguetón, sobre un fondo liso blanco roto con una o dos formas de color planas y suaves detrás. Sin texto, sin logotipos, sin rostros.`
