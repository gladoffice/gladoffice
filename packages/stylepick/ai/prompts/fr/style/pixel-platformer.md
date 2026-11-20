---
id: pixel-platformer
dimension: style
name: "Jeu de plateformes en pixel art"
summary: "Un niveau vu de côté, en pixels carrés nets : terre herbeuse et sol de briques, plateformes flottantes, pièces et coffres, collines et nuages sur plusieurs plans en parallaxe sous un ciel de jour lumineux."
swatch: ["#86CCF5", "#43A84B", "#9C5E36", "#C2553D", "#F2C24A"]
winsBack: [hard-offset-shadow]
finish: [matte]
tier: full
source: {"prompt":"45ad5e3d"}
---

## Technique
Construisez un écran de niveau à défilement horizontal sur une grille de tuiles de 16 pixels. Agrandissez par facteur entier : chaque pixel doit rester carré et net. Alignez les tuiles de terre couverte d’herbe, avec des blocs de brique ou de pierre aux changements de hauteur. Disposez plateformes flottantes, pièces et petits coffres sur la grille, de gauche à droite. Tracez chaque forme d’un contour de 1 pixel dans une nuance sombre de sa propre couleur, jamais en noir pur. Éclairez depuis le haut à gauche, avec un reflet et une ou deux nuances par matière.

## Matière et composition
Étalez l’arrière-plan sur trois ou quatre plans en parallaxe : buissons proches, collines ondulantes, montagnes lointaines, nuages doux. Chaque plan pâlit et bleuit avec la distance. Pour le ciel bleu lumineux, passez d’un ton à l’autre par bandes plates ou tramage ordonné, jamais en dégradé lisse. Réservez le tiers inférieur au sol et laissez le ciel dégagé pour le texte.

## En appoint
Ne reprenez qu’une rangée de tuiles de terre herbeuse au bord inférieur, ou une seule pièce.

## À éviter
Évitez personnages, objets, blocs, tuyaux, interfaces et niveaux de jeux connus (blocs à point d’interrogation, tuyaux de téléportation, héros célèbres), faux pixels flous ou inégaux, dégradés lisses sans tramage, contours noirs purs, jouets 3D lisses (jeu mobile casual) et simple technique sans niveau (pixel art 16 bits et 8 bits).

## Modèle de prompt d’image
`Niveau de jeu de plateformes en pixel art vu de côté montrant {subject} : grille de tuiles de 16 pixels agrandie par facteur entier, pixels carrés nets sans anticrénelage, tuiles de terre herbeuse et de brique, plateformes flottantes, pièces et petits coffres, trois ou quatre plans de collines et de nuages en parallaxe, ciel de jour lumineux en bandes tramées, contours sombres colorés de 1 pixel, lumière du haut à gauche, ciel dégagé en haut pour le texte. Ni texte, interface, logos, visages, personnages ou objets de jeu protégés par le droit d’auteur.`

## Notes pour le code
Affichez les images avec `image-rendering: pixelated` à une échelle entière (2×, 3×, 4×). Composez les niveaux avec les tuiles, plateformes, pièces et calques de parallaxe en pixels de GladOffice. Utilisez des angles droits, des bordures de 2 px de la couleur du contour et une police pixel pour les titres. Placez le corps du texte dans le ciel, en sans empattement lisible.
