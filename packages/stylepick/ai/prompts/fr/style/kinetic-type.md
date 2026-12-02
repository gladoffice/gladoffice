---
id: kinetic-type
dimension: style
name: "Typographie cinétique"
summary: "Une typographie qui bouge : de très grands mots gras glissent, s’étirent, tournent, changent d’échelle et se remplacent lettre à lettre en rythme, sur des aplats en deux ou trois couleurs franches."
swatch: ["#F4F1EA", "#111111", "#FF4A1C", "#2F5BFF", "#FFD23F"]
tier: full
source: {"prompt":"ffe4b4ab"}
---

## Technique
Faites des mots l’image. Composez-en quelques-uns dans une très grande police sans empattement, grasse ou large, souvent en capitales, bord à bord. Animez-les : lettres tombant une à une, mots glissant de côté pour chasser les précédents, lignes qui s’étirent, s’écrasent, tournent par pas de 90°, s’agrandissent jusqu’à remplir l’écran, puis laissent place au mot suivant par une coupe. Suivez le rythme : entrée rapide, brève pause pour lire, sortie nette. Alternez en rythme deux ou trois aplats francs entre fond et lettres. Répétez les mots, superposez les lignes et combinez versions en contour et en plein. En image fixe, saisissez les lettres en mouvement, tronquées, inclinées, superposées ou floues dans le sens du déplacement.

## Matière et composition
Gardez un rendu plat, graphique et affirmé. Placez peu de mots par écran, grands et serrés, sur une grille aux alignements tranchés. N’ajoutez pas de petits ornements : la typographie suffit à porter le dessin.

## En appoint
Ne reprenez qu’un titre dont les lettres apparaissent l’une après l’autre avec un bref décalage.

## À éviter
Les sculptures physiques en mouvement, tiges et bandes superposées (Art cinétique) ; les grilles calmes et statiques de petits caractères (Style suisse) ; les lettres tracées à la main (Lettrage à la main) ; les erreurs numériques et les pixels brisés (Glitch art) ; les longues phrases à l’écran ; les polices fines ou cursives ; un mouvement si rapide que les mots deviennent illisibles ; plus de trois couleurs.

## Modèle de prompt d’image
`Image de Typographie cinétique affirmée sur le thème {subject} : immenses formes de lettres sans empattement et grasses, saisies en plein mouvement, tronquées aux bords, inclinées, étirées et superposées, flou dans le sens du mouvement, formes répétées en contour et en plein, deux ou trois aplats francs séparés par des limites nettes. Traiter les lettres comme des formes graphiques abstraites, sans mots lisibles. Ni logos, ni personnes, ni visages.`

## Notes pour le code
Décomposez les titres en mots et en lettres (éléments span dont les copies sont masquées par `aria-hidden` et dont le texte complet reste accessible aux technologies d’assistance). Animez `transform` et `opacity` avec un léger décalage en cascade. Terminez les entrées du premier écran en 1.5 s maximum. Des séquences pilotées par le défilement peuvent agrandir ou faire glisser les mots à mesure que la lecture avance. Utilisez des sans empattement grasses ou larges et `font-variation-settings` pour varier la graisse ou la largeur lorsque la police le permet. En mode de réduction des animations, affichez d’emblée l’état final de tous les mots.
