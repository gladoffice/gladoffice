---
id: naive-doodle
dimension: style
name: "Gribouillage naïf"
summary: "Des traits de feutre tremblés et des remplissages griffonnés, joyeux et libres comme une page de carnet."
swatch: ["#FFFDF6", "#222222", "#FF6B5B", "#4DA3FF", "#FFD34E"]
winsBack: [basic-shape-clipart, svg-illustration]
finish: [matte]
tier: full
source: {"prompt":"b201fd9b"}
---

## Technique
Dessinez au feutre sur du papier blanc, vite et sans corriger. Les traits tremblent, les angles ne se rejoignent pas tout à fait et la perspective est devinée. Remplissez les formes de traits griffonnés qui laissent voir des bouts de papier blanc. Les formes géométriques simples sont bienvenues ici : un soleil rond, un toit triangulaire, une porte rectangulaire.

## Matière et composition
Les traits de feutre se superposent là où les couleurs se croisent, ce qui fonce les lignes. Semez quelques petits ajouts autour du sujet, étoiles, gribouillis, points, mais pas plus de cinq. Gardez un fond blanc ou d’une couleur pâle pour que le dessin semble posé sur du papier. Le texte peut s’installer sur le papier libre à gauche, idéalement dans une police manuscrite ou ronde.

## En appoint
N’empruntez que quelques gribouillis ou étoiles dessinés à la main près des titres.

## À éviter
La précision du vectoriel propre, la symétrie parfaite, les dégradés lisses, l’ombrage réaliste, des foules de décorations qui remplissent chaque vide.

## Modèle de prompt d’image
`Gribouillage naïf représentant {subject}, dessiné au marqueur sur du papier uni : lignes tremblantes, perspective imparfaite, remplissages griffonnés, quelques petites étoiles et zigzags griffonnés autour du sujet, joyeux et libre comme une page de carnet de croquis. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Peut se dessiner en SVG : une seule épaisseur de feutre avec des tracés légèrement tremblés (avec une graine fixe, pas au hasard à chaque chargement), extrémités arrondies, trois ou quatre couleurs, moins de 50 tracés. Rendez puis contrôlez selon la grille de qualité SVG ; si le résultat paraît raide ou brouillon, passez à un bitmap généré. Une police manuscrite et des bordures tremblées (rough.js) conviennent.
