---
id: terminal-session
dimension: style
name: "Session de terminal"
summary: "Une session en ligne de commande comme parti pris graphique : fenêtre sombre, texte à chasse fixe avec invites, commandes et résultats, curseur bloc clignotant, cadres tracés en caractères et quelques couleurs de signal."
swatch: ["#0C0F0A", "#C9D1C3", "#4BE36A", "#E5B842", "#5FA8D3"]
tier: full
source: {"prompt":"ca40c886"}
---

## Technique
Organisez le dessin comme un terminal texte : fenêtre sombre, une seule police à chasse fixe, un seul corps et une seule graisse, et grille de caractères fixe. Présentez une session : invite avec un chemin ou un signe dollar, commande courte, puis sorties en colonnes alignées, listes, barres de progression en caractères blocs et lignes d’état. Sur gris foncé ou noir, limitez les couleurs de signal : vert pour réussites et invites, ambre pour avertissements, bleu ou cyan pour chemins et liens, rouge uniquement pour erreurs, gris clair pour texte courant. Dessinez panneaux et tableaux avec des caractères de tracé. Placez un curseur bloc clignotant à la fin de la dernière ligne. Pour les titres, utilisez des lignes en capitales, des commentaires ou un bandeau plus grand en caractères blocs.

## Matière et composition
Gardez un rendu plat, net et mat, sans halo ni courbure. Utilisez une fenêtre à barre de titre fine ou sans barre, une colonne de texte alignée à gauche et beaucoup d’espace sombre sous la dernière invite. Limitez les lignes à 80 caractères.

## En appoint
Ne reprenez qu’une ligne d’invite avec un curseur bloc clignotant en police à chasse fixe.

## À éviter
Les images composées de caractères (Art ASCII) ; le tube en verre incurvé, les lignes de balayage, les halos et les points de phosphore (Écran cathodique) ; les pages produit sombres à dégradés et orbites lumineuses (minimalisme tech sombre) ; plus de quatre couleurs de signal ; les polices proportionnelles ; les vrais noms de produits, identifiants, clés ou chemins privés ; les longs pavés de faux code illisible.

## Modèle de prompt d’image
`Écran plat montrant une Session de terminal au sujet de {subject} : fenêtre sombre, caractères nets gris clair à chasse fixe, invites vertes, accents ambre et cyan, colonnes de résultats alignées, panneaux tracés en caractères et curseur bloc en fin de ligne. Sans courbure ni halo. Texte sous forme de lignes à chasse fixe floues, illisibles. Ni mots lisibles, ni logos, ni personnes, ni visages.`

## Notes pour le code
Employez une seule famille à chasse fixe, des unités `ch` pour les largeurs, `white-space: pre` pour les blocs de résultats et des caractères de tracé pour les cadres. Révélez les lignes par un effet de frappe (animation de largeur avec `steps()` ou ajout caractère par caractère). Faites clignoter le curseur vers 1 Hz. Gardez le texte réel et sélectionnable. En mode de réduction des animations, affichez d’emblée la session terminée et son curseur fixe.
