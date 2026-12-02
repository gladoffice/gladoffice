---
id: academic-paper
dimension: style
name: "Article scientifique composé"
summary: "La page d’un article scientifique composé : bloc de titre et d’auteurs centré, résumé, sections numérotées en typographie classique de livre à empattements, deux colonnes justifiées, équations, figures numérotées et légendées, et tableaux à filets."
swatch: ["#FFFFFF", "#111111", "#1F4E9C", "#6B6B6B", "#D9D9D9"]
tier: full
source: {"prompt":"0b8f7834"}
---

## Technique
Composez comme dans un système de typographie scientifique. Centrez un titre plus grand à empattements, puis placez un bloc d’auteurs et d’affiliations et un court résumé en retrait, de corps plus petit. Pour le corps, utilisez une police de livre à empattements classique (didone ou réale aux contrastes fins), du texte justifié, souvent sur deux colonnes, avec des sections et sous-sections numérotées en gras (« 1 Introduction », « 2.1 Méthode »). Centrez les équations hors texte et numérotez-les en marge droite. Les formules dans le texte sont en italique. Pour les figures, utilisez des graphiques linéaires et des schémas simples aux axes noirs fins et une légende numérotée dessous (« Figure 2. »). Les tableaux ont trois filets horizontaux seulement (haut, milieu, bas), sans traits verticaux. Numérotez les références dans une liste de corps plus petit et citez-les par des numéros entre crochets. Les liens et références peuvent être d’un bleu discret. Le rouge ne marque qu’un résultat mis en avant.

## Matière et composition
Gardez une page blanche, calme et dense, aux gouttières étroites, aux marges extérieures généreuses et au numéro de page en pied. Alignez tout sur le bloc de texte, sans élément flottant.

## En appoint
Ne reprenez qu’une légende numérotée sous un graphique aux traits fins, ou un tableau à trois filets.

## À éviter
Les identités de laboratoires très aérées avec grandes photos (Institut de recherche) ; les grilles asymétriques et les aplats rouges (Style suisse) ; les grandes photos et les grands titres italiques (style magazine) ; le texte courant sans empattement ; les cadres colorés, dégradés et icônes ; les vrais titres d’articles, noms d’auteurs et logos de revues.

## Modèle de prompt d’image
`Numérisation à plat d’une page d’article scientifique composé au sujet de {subject} : papier blanc, bloc de titre centré, deux colonnes justifiées en caractères fins à empattements sous forme de lignes floues et illisibles, équation hors texte centrée et numérotée en marge droite, graphique linéaire simple aux axes noirs fins et à légende numérotée, tableau à trois filets horizontaux et numéro de page en pied. Texte sous forme de lignes floues, illisibles. Ni mots lisibles, ni logos, ni personnes, ni visages.`

## Notes pour le code
Utilisez une police de livre à empattements aux vraies italiques et aux chiffres elzéviriens ou alignés, `text-align: justify` avec `hyphens: auto`, des colonnes CSS et des compteurs pour les sections, les figures et les équations. Composez les équations en MathML si possible. Pour les tableaux, utilisez seulement `border-top`, un filet au milieu et `border-bottom`. Aucun mouvement, ou un fondu calme.
