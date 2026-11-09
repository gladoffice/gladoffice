---
id: pixel
dimension: style
name: "Pixel art 16 bits"
summary: "Des pixels carrés visibles, seize couleurs et des dégradés tramés, comme un jeu du milieu des années 1990."
swatch: ["#1B1D2B", "#F4E9C8", "#E25A3C", "#3F8CD6", "#6FBF5B"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"ed559e69"}
---

## Technique
Dessinez sur une petite grille où chaque pixel est un carré visible, puis agrandissez sans lissage. Utilisez une palette fixe de seize couleurs et aucun anticrénelage : les bords sont en escalier et nets. Les dégradés, comme un ciel de coucher de soleil, se construisent avec des trames ordonnées entre deux couleurs. Les objets ont un contour sombre d’un pixel du côté opposé à la lumière.

## Matière et composition
La lumière vient d’une direction, avec deux ou trois nuances par couleur. Gardez des formes lisibles à la résolution native ; une tasse peut faire douze pixels de large. Les fonds utilisent des motifs répétés simples ou des bandes de couleur plates. Laissez à gauche une zone calme de ciel ou de mur pour le texte, en police pixel ou en sans propre.

## En appoint
N’empruntez qu’un sprite en pixel art ou une bande tramée.

## À éviter
Le faux pixel art aux bords flous ou aux tailles de grille irrégulières, plus de seize couleurs, les dégradés sans trame, des tailles de pixel mélangées dans une même scène.

## Modèle de prompt d’image
`Pixel art 16 bits représentant {subject} avec une palette limitée de 16 couleurs, pixels carrés visibles, pas d’anticrénelage, tramage pour les dégradés, une seule direction de lumière. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les images générées sont réduites à 256 sur 171 pixels, quantifiées en 16 couleurs et agrandies six fois au plus proche voisin. Affichez-les avec image-rendering: pixelated. L’interface peut utiliser une police pixel, des angles droits, des bordures de 2 px et des ombres pixel dures de 2 px.
