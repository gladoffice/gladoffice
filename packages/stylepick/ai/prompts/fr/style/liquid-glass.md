---
id: liquid-glass
dimension: style
name: "Verre liquide"
summary: "D’épaisses capsules et lentilles de verre transparent qui déforment et grossissent ce qui se trouve derrière elles sur leurs bords, avec de vifs reflets de bordure qui glissent quand les formes bougent."
swatch: ["#F3F5F9", "#0F1218", "#2E6BE6", "#F27D52", "#8FD6C8"]
winsBack: [glassmorphism]
finish: [gradient]
tier: full
source: {"prompt":"40f945f6"}
---

## Technique
Construisez panneaux, boutons et lentilles dans un verre épais et parfaitement transparent : capsules arrondies, cercles et rectangles doux. Le verre déforme ce qui se trouve derrière lui au lieu de le flouter : près de chaque bord incurvé, le contenu est grossi et tiré autour de la courbe, comme à travers une lentille ou une goutte d’eau, tandis que le centre reste presque intact. Un fin reflet spéculaire brillant court le long du bord depuis une seule direction de lumière, une légère ombre intérieure donne de l’épaisseur au verre, qui prend une douce teinte des couleurs situées derrière. Le verre se place sur des photographies vives ou des aplats de couleur pour que la réfraction se voie. En mouvement, les reflets glissent le long des bords, les formes s’étirent et se stabilisent avec un rebond élastique, et les gouttes voisines fusionnent et se séparent.

## Matière et composition
Clair, net et brillant, éclairé d’un seul côté. Utilisez une ou deux couches de verre sur une image pleine page, jamais des piles de panneaux, avec beaucoup d’image tout autour. Gardez le texte sur le verre grand et très contrasté.

## En appoint
N’empruntez qu’un seul élément : une capsule de verre transparent avec un reflet de bordure brillant, sur une image.

## À éviter
Les cartes translucides dépolies, très floues, à fine bordure (c’est le glassmorphisme), le plastique doux extrudé (néomorphisme), le verre sur un blanc uni où rien ne montre la réfraction, les ombres portées lourdes, les taches violet-bleu comme seul contenu derrière le verre, le texte peu contrasté sur le verre, le chrome biseauté et skeuomorphe.

## Modèle de prompt d’image
`Rendu de verre liquide représentant {subject} : d’épaisses lentilles de verre parfaitement transparent et des capsules arrondies posées sur le sujet, qui le déforment et le grossissent près de leurs bords incurvés comme des gouttes d’eau, presque sans flou, de vifs et fins reflets spéculaires le long des bords, de douces ombres intérieures, des couleurs vives vues à travers le verre, une lumière claire et nette venue d’un côté. Sans texte, sans logo, sans texte d’interface, sans personne, sans visage.`

## Notes pour le code
Utilisez un flou `backdrop-filter` faible ou nul, un filtre de déplacement SVG (`feDisplacementMap`) pour la réfraction des bords là où il est pris en charge, un reflet blanc intérieur et un bord en dégradé, avec des capsules complètes ou de grands rayons d’angle. Animez les reflets et les changements de taille avec une courbe élastique ; pour le mouvement réduit et les navigateurs sans ce filtre, revenez à un verre transparent avec le seul reflet de bordure. Associez une néo-grotesque épurée pour les titres et le texte.
