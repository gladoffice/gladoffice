---
id: generative
dimension: style
name: "Champ de flux génératif"
summary: "Des milliers de traits fins tracés dans un champ de flux à graine fixe, leur densité dessinant le contour du sujet."
swatch: ["#F5F2EA", "#1B2A41", "#C2553A", "#9AA5B1"]
winsBack: []
finish: [matte]
tier: short
source: {"prompt":"45f833b2"}
---

## Technique
Dessinez-le en code, pas avec un modèle d’image. Définissez un champ de vecteurs lisse, fondé sur un bruit à graine fixe, pour que la même graine donne toujours la même image, puis tracez des milliers de traits fins ou de particules qui le suivent. La densité et la longueur des traits bâtissent la silhouette : rares dehors, serrés dedans. Une ou deux encres sur blanc papier ou bleu nuit, traits de 0,5 à 1 px en faible opacité. Large marge calme.

## En appoint
N’empruntez qu’une bande de traits fluides à graine fixe, en texture de fond.

## À éviter
Un aléa sans graine qui change à chaque chargement, des traits épais, des couleurs arc-en-ciel en boucle, un champ si uniforme qu’aucune forme n’apparaît, un bitmap qui imite les traits.

## Modèle de prompt d’image
`Dessin génératif en champ de flux représentant {subject} : des milliers de lignes fines tracées à travers un champ de bruit lisse, la densité des lignes formant la silhouette du sujet, une ou deux couleurs d’encre sur blanc papier, chevauchements à faible opacité, large marge calme. Sans texte, sans logo, sans visage.`
