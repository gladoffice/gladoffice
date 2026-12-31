---
id: microscopy
dimension: style
name: "Microscopie optique"
summary: "Une vue au microscope optique : cellules, cristaux et diatomées dans un champ circulaire ou en plein cadre, colorants fluorescents sur fond noir ou coloration rose et violette sur fond blanc, avec barre d’échelle et fines légendes."
swatch: ["#0B0F14", "#E9F2EE", "#2FD48A", "#E0489B", "#3E7BE8"]
tier: full
source: {"prompt":"95f6ff98"}
---

## Technique
Reproduire une vue au microscope optique et choisir un mode d’observation par composition. En fluorescence, faire luire les structures fines sur fond noir, chaque colorant révélant un type de structure : noyaux bleus, fibres vertes, membranes magenta. En fond clair, montrer une coupe mince colorée en rose, violet ou bleu-vert, éclairée en lumière blanche, avec des rangées bien distinctes de parois cellulaires, de vaisseaux et de noyaux. Inclure au besoin des cristaux en lumière polarisée ou des diatomées d’aspect vitreux. Traiter l’image comme une coupe optique plane : un seul plan net, un halo diffus au-dessus et au-dessous. Adopter le champ circulaire de l’oculaire ou remplir la page.

## Matière et composition
Respecter la plausibilité biologique : dans un même tissu, serrer les cellules les unes contre les autres et leur donner une taille comparable. Structurer la composition autour du champ circulaire, placer une fine barre d’échelle blanche dans un coin de la page et tirer des traits de rappel fins vers de courtes légendes. Laisser de grandes surfaces noires ou blanches.

## En appoint
Reprendre uniquement un champ circulaire avec une barre d’échelle ou une bordure de cellules serrées.

## À éviter
Éviter les reliefs gris aux bords lumineux (Micrographie MEB), les motifs cellulaires générés sans rapport avec la biologie (Cellules de Voronoï, Motifs de réaction-diffusion), les hélices d’ADN lumineuses, les virus en boules hérissées, les modèles moléculaires bleus, les visages ou les yeux dans les cellules, tous les colorants à pleine intensité simultanément, les images de microscope à titre décoratif et les légendes mal attribuées.

## Modèle de prompt d’image
`Micrographie optique de {subject} : coupe optique fine vue au microscope, cellules plausibles avec des parois et un noyau chacune, serrées dans un tissu, colorants fluorescents verts, magenta et bleus lumineux sur fond noir, ou coupe colorée en rose et violet éclairée en lumière blanche, un seul plan focal net avec halo diffus à l’arrière, champ circulaire. Sans texte, sans barre d’échelle, sans légende, sans logo, sans hélice d’ADN, sans visage.`

## Notes pour le code
Recadrer les images avec un masque circulaire. Figurer la barre d’échelle par un simple filet blanc ou noir et indiquer sa longueur en petits caractères. Tracer les traits de rappel sur un pixel de large. Associer une grotesque au dessin précis à une police à chasse fixe pour les mesures. En animation, faire progressivement la mise au point et déplacer légèrement le champ comme si la lame bougeait. Si les animations sont réduites, afficher le champ net.
