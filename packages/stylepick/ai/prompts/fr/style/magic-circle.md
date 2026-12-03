---
id: magic-circle
dimension: style
name: "Géométrie des cercles magiques"
summary: "Des diagrammes ésotériques tracés à la règle et au compas : cercles concentriques, polygones imbriqués, figures étoilées, anneaux de glyphes inventés et fins rayons, en traits d’or ou d’ivoire sur des tons nocturnes profonds."
swatch: ["#0E0B14", "#E9DFC7", "#C9A44C", "#6B4FA0", "#8C2F39"]
tier: full
source: {"prompt":"dcfaf0f0"}
---

## Technique
Construisez le dessin à partir de diagrammes géométriques précis, comme dans les anciens manuscrits ésotériques et les grimoires de fantasy. Débutez par des cercles concentriques, divisez-les avec des triangles, carrés, hexagones et polygones étoilés à sept ou huit pointes, tous imbriqués, et placez entre les cercles des anneaux de petits glyphes inventés, de points et de graduations. Ajoutez des rayons, des croissants de lune, de petites planètes en orbite, des yeux lumineux et des constellations en pointillés. Tracez des lignes fines et régulières, comme à la plume, au compas et à la règle, en or vieilli ou ivoire sur un fond nocturne violet presque noir, indigo ou rouge sang-de-bœuf. Composez en capitales gravées ou en caractères classiques à empattements nets et très espacés, parfois disposés en cercle.

## Matière et composition
Recherchez un rendu sombre, précis et symétrique. Centrez un grand diagramme ou encadrez la page par un cercle et des diagrammes d’angle. Vous pouvez ajouter une texture de parchemin, une faible poussière d’étoiles et un léger effet d’usure sur les traits, sans perdre la précision de la géométrie.

## En appoint
Ne reprenez qu’un cercle au trait fin, dont l’anneau de petits glyphes entoure un titre.

## À éviter
Herbes sèches, bougies et flacons de potions dans une pièce douillette (Sorcière cosy), montagnes peintes et paysages magiques lumineux (Fantasy épique), soleils rayonnants et gradins sur aplats colorés (Art déco). Évitez symboles de religions et groupes réels, croix et pentagrammes inversés, scènes sanglantes et crânes, mots lisibles ou alphabets réels dans les anneaux de glyphes, géométrie vacillante, irrégulière ou esquissée à main levée et couleurs néon.

## Modèle de prompt d’image
`Diagramme géométrique ésotérique de {subject} : cercles concentriques, triangles, carrés et polygones étoilés imbriqués, anneaux de petits glyphes inventés et de graduations, rayons, croissants de lune et petites planètes en orbite, traits fins et précis en or vieilli et ivoire comme à la règle et au compas, fond violet presque noir et faible poussière d’étoiles, composition symétrique. Glyphes inventés et illisibles. Ni symboles religieux réels, ni texte, ni logos, ni personnes, ni visages.`

## Notes pour le code
Dessinez les diagrammes en SVG, avec des cercles, des étoiles en `<polygon>` et des anneaux de texte ou de glyphes sur un `<textPath>` circulaire. Gardez des traits fins (1 à 1.5 px) dans le rôle couleur or ou ivoire. Associez des titres en capitales gravées ou à empattements nets et un texte aux empattements sobres. Animez les anneaux en rotation lente et opposée et les lignes qui se tracent. En mode de réduction des animations, affichez le diagramme fini.
