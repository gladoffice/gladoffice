---
id: dither-1bit
dimension: style
summary: "Solo pixel bianchi e neri, ogni grigio costruito con trame ordinate o con la granulosità della diffusione dell’errore."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Riduci l’immagine a bianco e nero a bassa risoluzione, circa 512 pixel di larghezza, poi ingrandiscila senza ammorbidirla. Costruisci ogni mezzatinta con trame di pixel: una griglia ordinata di tratteggio incrociato per le aree lisce come il cielo, la granulosità della diffusione dell’errore per le superfici organiche. Mantieni almeno cinque gradini di tono leggibili tra il nero pieno e il bianco, e illumina il soggetto con un forte contrasto perché la sua sagoma resista.

## As an accent
Riprendi solo una fascia di grigio ottenuta con dithering come texture.

## Avoid
Pixel grigi o bordi ammorbiditi, ingrandimenti sfocati, tinte colorate, trame così fini da sembrare un grigio uniforme.

## Image prompt template
`{subject} come immagine con dithering a 1 bit: solo pixel bianchi e neri, mezzitoni costruiti con trame ordinate di tratteggio incrociato Bayer e granulosità da diffusione dell’errore, pixel quadrati nitidi senza anti-aliasing, bassa risoluzione, forte contrasto. Niente testo, niente loghi, niente volti.`
