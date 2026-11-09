---
id: paper-layers
dimension: style
name: "Papier découpé en couches"
summary: "Cinq à sept feuilles de papier de couleur aux bords nets, avec des ombres douces entre les couches."
swatch: ["#F6EFE6", "#2D4B5A", "#E07A5F", "#81B29A", "#F2CC8F"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"b2c5f382"}
---

## Technique
Construisez l’image à partir de cinq à sept feuilles de papier cartonné de couleur, découpées à la lame et empilées avec de petits écarts. Chaque couche est une couleur plate ; la profondeur vient de l’ombre douce que chaque feuille projette sur celle de derrière. Les formes sont simplifiées à ce que des ciseaux peuvent couper : courbes lisses, pointes nettes, aucune texture fine.

## Matière et composition
Le papier a une légère texture de fibres et des bords un peu relevés. La lumière vient uniformément de face, un peu du haut, pour que les ombres tombent vers le bas et sur le côté. Ordonnez les couches du clair au fond au plus foncé devant, ou l’inverse pour les scènes de nuit. Gardez la couche la plus profonde unie à gauche pour le texte.

## En appoint
N’empruntez qu’un bord de papier découpé ondulé avec une ombre douce comme séparateur de section.

## À éviter
Les matières brillantes, le lisse du rendu 3D, les contours, les dégradés à l’intérieur d’une couche, les détails minuscules qu’aucune lame ne pourrait couper.

## Modèle de prompt d’image
`Papier découpé en couches représentant {subject}, fait de cinq à sept feuilles de carton coloré aux bords nets, ombres douces et réalistes entre les couches qui créent la profondeur, photographié de face sous une lumière uniforme. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les images principales doivent être des bitmaps générés. De simples séparateurs en couches peuvent être en SVG ou en formes CSS avec filter: drop-shadow(0 4px 6px rgb(0 0 0 / 0.15)), trois à cinq couches aux couleurs de la palette, contrôlées après rendu. Une typographie humaniste arrondie s’y accorde bien.
