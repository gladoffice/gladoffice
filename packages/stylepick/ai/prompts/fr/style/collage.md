---
id: collage
dimension: style
name: "Collage multimédia"
summary: "Papier déchiré, bouts de trame, traces de peinture et ruban adhésif, superposés à la main de biais."
swatch: ["#F1EADF", "#262626", "#D9502F", "#3C6E91", "#E9C46A"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"dcf6b333"}
---

## Technique
Assemblez le sujet à partir de morceaux de matières différentes : papier de couleur déchiré, bouts d’imprimés avec leur trame, aplats de gouache, une bande de ruban de masquage. Chaque objet peut être fait d’une matière différente : une théière découpée dans une page imprimée et son couvercle peint. Les morceaux sont posés de biais et se chevauchent, tenus par du ruban ou de la colle.

## Matière et composition
Montrez les vrais bords des matières : la fibre blanche d’une déchirure, l’ombre sous un morceau soulevé, le léger brillant du ruban. Mélangez librement les échelles mais gardez un point focal clair. Utilisez un fond de papier ou de carton uni et laissez la gauche plus vide pour le texte. Limitez la couleur à quatre ou cinq teintes plus le noir et le papier, pour que la variété vienne de la texture et non du bruit coloré.

## En appoint
N’empruntez qu’un bord de papier déchiré ou une bande de ruban sur une image.

## À éviter
Des mots ou lettres lisibles dans les bouts de papier, des photos de vraies personnes, des marques, des détourages numériques trop propres, des tas chaotiques sans point focal.

## Modèle de prompt d’image
`Collage en techniques mixtes représentant {subject}, fait de papier de couleur déchiré, de chutes de magazine imprimées en trame et découpées sans texte lisible, de traces de gouache et de bandes de ruban de masquage, pièces superposées en angles légers, texture analogique sur un carton uni. Aucun texte, aucune lettre, aucun logo, aucune personne, aucun visage.`

## Notes pour le code
Les images doivent être des bitmaps générés. Dans la mise en page, rappelez le collage avec des blocs tournés de 1 à 2 degrés, des masques de bord déchiré (mask-image avec un bord bitmap) et une image de bande de ruban. Gardez le texte courant sur des panneaux propres et non pivotés pour qu’il reste lisible.
