---
id: microscopy
dimension: style
name: "Microscopie optique"
summary: "Une vue au microscope optique : cellules, cristaux et diatomées dans un champ circulaire ou en plein cadre, colorants fluorescents sur fond noir ou coloration rose et violette sur fond blanc, avec barre d’échelle et fines légendes."
swatch: ["#0B0F14", "#E9F2EE", "#2FD48A", "#E0489B", "#3E7BE8"]
tier: full
source: {"prompt":"f3312212"}
---

## Technique
Reproduire une vue au microscope optique et choisir un mode d’observation par composition. En fluorescence, faire luire les structures fines sur fond noir, chaque colorant révélant un type de structure : noyaux bleus, fibres vertes, membranes magenta. En fond clair, montrer une coupe mince colorée en rose, violet ou bleu-vert, éclairée en lumière blanche, avec des rangées bien distinctes de parois cellulaires, de vaisseaux et de noyaux. Inclure au besoin des cristaux en lumière polarisée ou des diatomées d’aspect vitreux. Traiter l’image comme une coupe optique plane : un seul plan net, un halo diffus au-dessus et au-dessous. Adopter le champ circulaire de l’oculaire ou remplir la page.

## Matière et composition
Respecter la structure de l’échantillon. Dans un même tissu vivant, serrer les cellules les unes contre les autres et leur donner une taille comparable. Chacune possède une paroi ou une membrane et un noyau. Les cristaux ont des arêtes droites et des faces planes, sans cellules. Les fibres forment de longs fils qui se croisent et se chevauchent. Structurer la composition autour du champ circulaire, placer une fine barre d’échelle dans un coin de la page, noire en champ clair et blanche en champ sombre, et tirer des traits de rappel fins vers de courtes légendes. Laisser de grandes surfaces noires ou blanches.

## En appoint
Reprendre uniquement un champ circulaire avec une barre d’échelle ou une bordure de cellules serrées.

## À éviter
Éviter les reliefs gris aux bords lumineux (Micrographie MEB), les motifs cellulaires générés sans rapport avec la biologie (Cellules de Voronoï, Motifs de réaction-diffusion), les hélices d’ADN lumineuses, les virus en boules hérissées, les modèles moléculaires bleus, les visages ou les yeux dans les cellules, tous les colorants à pleine intensité simultanément, les images de microscope à titre décoratif et les légendes mal attribuées.

## Modèle de prompt d’image
`Micrographie optique de {subject} : coupe optique fine vue au microscope, avec une structure fidèle à l’échantillon. Dans un tissu vivant, les cellules sont serrées les unes contre les autres et possèdent chacune un seul noyau. En lumière polarisée, les cristaux présentent des arêtes droites et des faces planes, sans cellules. Les fibres, elles aussi dépourvues de cellules, forment de longs fils qui se croisent. Faire briller les colorants fluorescents verts, magenta et bleus sur fond noir, ou éclairer en lumière blanche une coupe colorée en rose et violet. Garder un seul plan focal net, avec un halo diffus à l’arrière, dans un champ circulaire. Sans texte, sans barre d’échelle, sans légende, sans logo, sans hélice d’ADN, sans visage.`

## Notes pour le code
Recadrer les images avec un masque circulaire. Figurer la barre d’échelle par un simple filet, noir en champ clair et blanc en champ sombre, et indiquer sa longueur en petits caractères. Tracer les traits de rappel sur un pixel de large. Associer une grotesque au dessin précis à une police à chasse fixe pour les mesures. En animation, faire progressivement la mise au point et déplacer légèrement le champ comme si la lame bougeait. Si les animations sont réduites, afficher le champ net.
