---
id: monochrome-ui
dimension: style
name: "Interface monochrome"
summary: "Des interfaces uniquement en noir, blanc et gris : filets nets, commandes carrées ou légèrement arrondies, hiérarchie typographique forte, blocs noirs inversés pour faire ressortir l’essentiel et aucune couleur d’accent."
swatch: ["#FFFFFF", "#0A0A0A", "#6E6E6E", "#D9D9D9", "#F2F2F2"]
tier: full
source: {"prompt":"9db70284"}
---

## Technique
N’utilisez aucune teinte : blanc, noir et deux ou trois gris neutres seulement. Créez la hiérarchie par la typographie et le contraste : une néo-grotesque précise ou une police à chasse fixe, noir gras pour les titres, gris moyen pour le texte secondaire, blocs inversés (texte blanc sur noir) pour l’action principale, l’onglet sélectionné ou le chiffre clé. Structurez l’écran par des filets de 1px et une grille stricte au lieu de cartes et d’ombres. Tracez des commandes carrées ou légèrement arrondies, qui se remplissent de noir au survol et à la sélection. Si vous utilisez des images, prenez des photos en noir et blanc. Dans les graphiques, distinguez les séries par le noir, les gris et des motifs comme des hachures et des points. Le rendu peut être clair (fond blanc) ou sombre (fond noir), mais reste entièrement monochrome dans les deux cas.

## Matière et composition
Gardez un rendu net, plat et très contrasté. Alignez tout sur une grille de filets visible. Composez un seul élément clé en grand par écran et gardez le reste petit et ordonné.

## En appoint
Ne reprenez qu’un bloc noir inversé au texte blanc pour l’action principale.

## À éviter
Toute couleur d’accent, tout voyant coloré et tout gris teinté ; les fonds presque noirs à dégradés et orbites lumineux (minimalisme tech sombre) ; les contours noirs épais aux ombres décalées et nettes (Néobrutalisme) ; les gris doux peu contrastés sur blanc papier (Écran à encre électronique) ; les aplats rouges et les photomontages (Style suisse) ; les ombres, dégradés, flous et formes rebondies.

## Modèle de prompt d’image
`Rendu à plat net d’une Interface monochrome sur le thème {subject} : noir, blanc et gris neutres seulement, filets nets de 1px sur une grille stricte, commandes carrées en contour, blocs noirs inversés avec des formes blanches, vignettes de photos en noir et blanc, séries de graphiques hachurées et pointillées, contraste élevé, aucune couleur. Texte sous forme floue, illisible. Ni mots lisibles, ni logos, ni personnes, ni visages.`

## Notes pour le code
Limitez la palette aux gris neutres et vérifiez qu’aucun composant n’introduit sa propre teinte (liens, contours de focus, graphiques). Utilisez des bordures de 1px, un `border-radius` de 0 à 4 px et aucun `box-shadow`. Indiquez le focus par un épais contour noir ou blanc. Prenez une néo-grotesque ou une police à chasse fixe. Au survol, utilisez un fondu court ou une inversion instantanée.
