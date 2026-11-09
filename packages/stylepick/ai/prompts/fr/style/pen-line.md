---
id: pen-line
dimension: style
name: "Plume et lavis"
summary: "Des traits d’encre assurés, des hachures croisées pour l’ombre, puis un léger lavis en deux couleurs."
swatch: ["#FAF7F0", "#1F1F1F", "#5E7FA3", "#D49A6A", "#9AA79C"]
winsBack: [svg-illustration]
finish: [matte]
tier: full
source: {"prompt":"b7d2d959"}
---

## Technique
Dessinez tout d’abord à la plume fine : des contours assurés, puis des hachures parallèles et croisées pour l’ombre. Les traits varient légèrement d’épaisseur et s’arrêtent parfois un peu tôt, ce qui montre la main. Ajoutez ensuite un lavis libre en deux couleurs qui ne remplit pas toutes les formes et peut déborder des traits.

## Matière et composition
Le trait reste le porteur principal ; le lavis ne fait que suggérer la couleur et la lumière. Laissez le papier blanc dans les zones les plus claires. Dessinez les fonds plus légers et plus clairsemés que le sujet, pour que la profondeur se lise dans la densité du trait. Le texte peut s’installer sur le papier libre à gauche. De petits détails observés, un rebord ébréché ou une pierre descellée, donnent l’impression d’un dessin vu plutôt qu’inventé.

## En appoint
N’empruntez que quelques traits hachurés dessinés à la main comme séparateur ou petite illustration.

## À éviter
Les traits mécaniques d’épaisseur parfaitement égale, les aplats de couleur jusqu’aux bords, les gros contours de dessin animé, le lissage numérique qui supprime tout tremblement.

## Modèle de prompt d’image
`Dessin à l’encre au fineliner représentant {subject}, aux lignes assurées et aux hachures croisées pour les ombres, terminé par un lavis d’aquarelle léger en deux couleurs, précis mais visiblement fait à la main, papier blanc. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les illustrations principales doivent être des bitmaps générés. De petits dessins au trait peuvent être en SVG s’ils restent clairsemés : une seule épaisseur, extrémités arrondies, couleur d’encre uniquement, moins de 40 tracés, et contrôlés selon la grille de qualité SVG après rendu. Fond blanc chaud et encre presque noire pour le texte.
