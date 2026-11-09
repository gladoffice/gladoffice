---
id: pixel-8bit
dimension: style
name: "Pixel art 8 bits"
summary: "De gros pixels visibles, quelques couleurs par sprite et des fonds plats, comme une console de salon du milieu des années 1980."
swatch: ["#101020", "#F8F8F0", "#E04830", "#3870E0", "#58C838"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: short
source: {"prompt":"8df5e371"}
---

## Technique
Travaillez sur une toute petite grille, environ 128 pixels de large, agrandie au plus proche voisin pour que chaque pixel soit un carré net. Chaque sprite prend trois couleurs plus la transparence, tirées d’une palette fixe d’environ 25, sans anticrénelage ni dégradé tramé. Fonds en aplat ou en tuiles simples ; le sujet est une silhouette lisible de quelques dizaines de pixels. Les images générées sont réduites, quantifiées et agrandies de la même façon.

## En appoint
N’empruntez qu’un gros sprite ou une rangée de tuiles en pixels carrés.

## À éviter
Des pixels flous ou inégaux, des dégradés lisses, plus de quatre couleurs par sprite, des tailles de pixel mélangées, du détail haute résolution.

## Modèle de prompt d’image
`Pixel art 8 bits représentant {subject} : très basse résolution, gros pixels carrés, trois couleurs par sprite tirées d’une palette limitée, pas d’anticrénelage, pas de tramage, fond uni ou tuiles simples, silhouette lisible. Pas de texte, pas de logo, pas de visage.`
