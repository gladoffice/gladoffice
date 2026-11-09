---
id: dither-1bit
dimension: style
name: "Tramage 1 bit"
summary: "Uniquement des pixels noirs et blancs ; chaque gris naît d’une trame ordonnée ou d’une diffusion d’erreur."
swatch: ["#000000", "#FFFFFF", "#F0EEE6", "#2B2B2B"]
winsBack: [pure-black]
finish: [matte]
tier: short
source: {"prompt":"7a85e607"}
---

## Technique
Réduisez l’image en noir et blanc à basse résolution, environ 512 pixels de large, puis agrandissez sans lissage. Chaque demi-teinte se construit en motifs de pixels : une trame ordonnée en croisillons pour les zones lisses comme le ciel, un semis de diffusion d’erreur pour les surfaces organiques. Gardez au moins cinq paliers lisibles entre noir plein et blanc, et éclairez le sujet en fort contraste pour que sa silhouette tienne.

## En appoint
N’empruntez qu’une bande de gris tramé comme texture.

## À éviter
Des pixels gris ou des bords lissés, un agrandissement flou, des teintes colorées, des trames si fines qu’elles deviennent un gris uni.

## Modèle de prompt d’image
`{subject} en image tramée sur 1 bit : uniquement des pixels noirs et blancs, demi-teintes construites avec des motifs de hachures croisées de Bayer ordonnées et un grain de diffusion d’erreur, pixels carrés nets sans anticrénelage, basse résolution, fort contraste. Sans texte, sans logo, sans visage.`
