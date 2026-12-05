---
id: e-ink
dimension: style
name: "Écran à encre électronique"
summary: "Le rendu du papier électronique : fond blanc papier mat, texte et images en quelques gris doux, contraste bas, aucune couleur et traces légères de la page précédente."
swatch: ["#E9E8E3", "#B8B7B2", "#7A7975", "#3E3E3B", "#1F1F1D"]
tier: full
source: {"prompt":"7e85b397"}
---

## Technique
Placez tout sur un fond blanc papier mat, légèrement chaud et jamais lumineux. Réglez le texte en gris anthracite foncé plutôt qu’en noir, avec une police de livre à empattements sobre ou une sans empattement simple, des corps de lecture et de larges marges de page. Ramenez les images à quelques niveaux de gris (environ seize), légèrement aplatis, avec un tramage ordonné fin dans les zones lisses. N’ajoutez aucune couleur : créez la hiérarchie avec le corps, la graisse, les filets et les panneaux gris. Il peut subsister, sous la page courante, une légère rémanence de la précédente (une trace gris pâle de ses lignes et formes). Limitez les commandes à des cadres simples et au texte souligné, comme sur une liseuse ou un panneau en papier électronique.

## Matière et composition
Visez un contraste bas et un aspect mat, calme. Utilisez une seule colonne, avec des numéros de page, des titres courants ou une barre de progression fine, et de simples panneaux encadrés pour une ligne d’état ou une liste. Procédez par paliers, jamais par fondus continus : un seul flash précède l’apparition de la nouvelle page.

## En appoint
Ne reprenez qu’un panneau blanc papier, avec du texte anthracite et une image tramée en niveaux de gris.

## À éviter
Le noir pur sur blanc pur et les autres rendus d’écran très contrastés (Interface monochrome) ; les pixels exclusivement noirs et blancs (Tramage 1 bit) ; le halo du rétroéclairage, les dégradés, les ombres, les surfaces brillantes et toute couleur ; les transitions animées fluides ; les chiffres à sept segments (Affichage LCD à segments).

## Modèle de prompt d’image
`Image de {subject} sur un écran à encre électronique : fond blanc papier mat, anthracite doux et quelques niveaux de gris seulement, contraste bas, tramage ordonné fin dans les zones lisses, tons légèrement aplatis, aucun halo de rétroéclairage, faible rémanence d’une image précédente, rendu calme et discret. Ni couleur, ni texte, ni logos, ni personnes, ni visages.`

## Notes pour le code
Utilisez un fond autour de `#E9E8E3`, un texte autour de `#2B2B29` et des gris neutres uniquement. Convertissez les images en niveaux de gris avec un contraste réduit (`filter: grayscale(1) contrast(0.85)`), ou postérisez-les en seize niveaux. Utilisez une interpolation `steps()` ou n’animez pas du tout ; un changement de page peut provoquer un seul flash gris clair. Évitez `box-shadow` et les dégradés.
