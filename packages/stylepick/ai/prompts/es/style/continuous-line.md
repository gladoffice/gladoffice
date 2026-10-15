---
id: continuous-line
dimension: style
name: "Línea continua"
summary: "Una línea ininterrumpida de grosor uniforme dibuja todo el sujeto, a veces sobre una forma plana de color suave."
swatch: ["#FAF8F3", "#1A1A1A", "#E8B4A0", "#9DB7C9"]
winsBack: ["svg-illustration"]
finish: [matte]
tier: short
---

## Cómo funciona
Dibuja todo el sujeto con una línea ininterrumpida de grosor uniforme sin levantar el trazo: vuelve sobre los bordes, hace bucles en las articulaciones y se cruza cuando haga falta. Reduce los giros y deja algunas formas abiertas. Usa una línea casi negra sobre blanco roto, con una o dos formas planas de color suave detrás, ligeramente desregistradas. En SVG, usa un solo trazado, un grosor de 1,5 a 2,5 px y extremos redondeados; compruébalo con svgQualityGate después de renderizar.

## Como detalle
Toma solo una línea ininterrumpida que dibuje un único objeto.

## Evita
Trazos interrumpidos o reiniciados, grosor variable, sombreado o rayado y tantos bucles que se convierta en un garabato.

## Plantilla de prompt para imágenes
`Single continuous-line drawing of {subject}: one unbroken near-black line of even weight describes every shape without lifting the pen, minimal and playful, on a plain off-white ground with one or two soft flat color shapes behind. No text, no logos, no faces.`
