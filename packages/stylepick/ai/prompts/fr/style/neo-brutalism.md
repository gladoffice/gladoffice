---
id: neo-brutalism
dimension: style
name: "Néo-brutalisme"
summary: "Des contours noirs épais, des ombres portées dures et des blocs saturés plats, bruyants et directs."
swatch: ["#FFFDF5", "#111111", "#FF6B35", "#4ECDC4", "#FFE66D"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"8d70713f"}
---

## Technique
Dessinez chaque objet avec un épais contour noir et remplissez-le d’une seule couleur plate et saturée. Donnez à chaque forme une ombre portée dure et sans flou, en noir plein, en général vers le bas à droite. Les formes sont simples et un peu maladroites exprès, comme faites vite au feutre et à la règle. Les couleurs sont vives et assumées, plusieurs à la fois.

## Matière et composition
Il n’y a ni texture ni dégradé. Empilez et superposez les formes avec leurs ombres pour que la profondeur se lise comme des autocollants superposés. Utilisez des proportions trapues, un peu trop grandes. Alignez sur une grille évidente, mais laissez un élément pencher ou s’échapper. Gardez à gauche une zone blanc cassé ou d’une couleur, encadrée du même contour épais, pour le texte. Gardez des décalages d’ombre identiques partout.

## En appoint
N’empruntez qu’une carte à gros contour avec une ombre portée dure.

## À éviter
Les ombres floues et douces, les dégradés, les traits fins et élégants, les couleurs assourdies, la douceur pastel arrondie.

## Modèle de prompt d’image
`Illustration néobrutaliste représentant {subject} : épais contours noirs, ombres noires dures décalées, aplats de couleurs saturées, formes simples un peu maladroites, fond blanc cassé. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Se construit directement en CSS et SVG : border: 3px solid #111, box-shadow: 4px 4px 0 #111, aplats, pas de rayon ou un petit. Illustrations SVG de moins de 40 formes, contrôlées après rendu. Utilisez une grotesque lourde pour les titres et gardez le même décalage sur chaque composant.
