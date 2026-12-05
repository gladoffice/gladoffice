---
id: soft-utility-ui
dimension: style
name: "Interface utilitaire douce"
summary: "Des interfaces conviviales pour les applis du quotidien : fond gris clair, cartes blanches aux coins très arrondis, grands chiffres gras, boutons en pilule, icônes pleines simples et une ou deux couleurs d’accent douces."
swatch: ["#F1F2F4", "#1C1E22", "#4C6FFF", "#FF8A65", "#8BD3B5"]
tier: full
source: {"prompt":"17afbabd"}
---

## Technique
Concevez une application mobile pratique pour les tâches courantes : fond gris clair et cartes blanches à grands coins arrondis (environ 20 à 28 px sur téléphone), avec une ombre très légère ou aucune. Donnez un seul rôle à chaque carte : grand chiffre gras ou titre court, petit libellé gris, anneau de progression ou barre simple et bouton en pilule. Utilisez une sans empattement arrondie ou géométrique et conviviale, en gras pour les chiffres et les titres, en graisse normale pour les libellés, avec des écarts de corps nets. Placez des icônes simples et pleines dans de petits cercles teintés. Marquez les actions d’un accent principal (bleu franc ou violet) et les catégories d’une ou deux couleurs secondaires douces. Aérez les lignes de liste, avec une icône au début et un chevron. Placez en bas une barre d’onglets à quatre ou cinq icônes.

## Matière et composition
Composez à plat, de manière douce et ordonnée, avec de généreuses marges intérieures et des intervalles réguliers entre les cartes. Empilez-les en une colonne sur téléphone et en deux ou trois sur les écrans plus larges. Chaque cible tactile mesure au moins 44 px.

## En appoint
Ne reprenez qu’une carte blanche arrondie avec un grand chiffre gras, un petit libellé et un bouton en pilule.

## À éviter
Les reliefs qui semblent extrudés du fond par deux ombres, une claire et une sombre (Neumorphisme) ; les mosaïques de tuiles de multiples dimensions (Grille bento) ; les panneaux givrés translucides (Glassmorphisme) ; les feuilles de papier superposées aux ombres nettes (Material Design) ; les tuiles d’aplats aux bords durs, jointives (Interface à tuiles) ; le texte gris fin, les tableaux denses, les dégradés partout et les illustrations décoratives.

## Modèle de prompt d’image
`Rendu net et plat d’une interface mobile conviviale sur le thème {subject} : fond gris clair, cartes blanches à grands coins arrondis et ombres très douces, grands chiffres gras figurés par des formes floues, anneaux et barres simples de progression, boutons en pilule, petites icônes pleines dans des cercles teintés, un accent bleu franc et un accent corail doux ou menthe, grands espacements. Texte sous forme floue, illisible. Ni mots lisibles, ni logos, ni personnes, ni visages.`

## Notes pour le code
Utilisez un fond gris et des cartes blanches (`border-radius` de 20 à 28 px), avec un `box-shadow` doux à une opacité de 2% à 6%, ou sans ombre. Choisissez une police géométrique arrondie sans empattement avec des chiffres tabulaires. Donnez aux boutons une forme de pilule et une hauteur d’au moins 44 px. Pour le mouvement, ajoutez un rebond doux et rapide au toucher et une courte montée à l’apparition des cartes.
