---
id: ink-wash
dimension: style
name: "Lavis d’encre chinois"
summary: "Une atmosphère faite de tons d’encre et de grands vides de papier ; peu de traits, beaucoup de sens."
swatch: ["#F4F1EA", "#2B2B2B", "#8C8C8C", "#C8C3B8"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"4a497300"}
---

## Technique
Tout est fait à l’encre : dense, pâle, sèche et humide, avec au moins quatre paliers distincts entre le noir et le gris clair. Décrivez le sujet en quelques traits précis et laissez le reste au papier vide et à la brume. Gardez au moins la moitié de l’image non peinte ; le papier vide est le ciel, l’eau ou le brouillard, ne le remplissez donc jamais de couleur.

## Matière et composition
Laissez voir le grain du papier de riz et l’encre qui y fuse. Utilisez des traits secs et cassés pour la roche, l’écorce et les toits. Composez avec une vue lointaine haute ou à niveau : le premier plan ancré dans un coin, les plans lointains presque effacés. Placez le texte dans le papier vide avec la retenue d’une inscription, mais n’ajoutez jamais de vrais sceaux ni de poèmes.

## En appoint
N’empruntez que deux choses : de généreux espaces vides et un lavis d’encre pâle comme fond ou séparateur.

## À éviter
Les sceaux et la calligraphie, les remplissages colorés, le réalisme à point de fuite occidental, les dégradés numériques déguisés en encre, tous les éléments à la même densité.

## Modèle de prompt d’image
`Peinture chinoise au lavis d’encre sur papier de riz xuan représentant {subject}. Encre allant du noir dense au lavis gris pâle, texture de pinceau sec, brume douce entre les plans, beaucoup de vide, quelques traits précis, monochrome. Aucun sceau, aucune calligraphie, aucun texte, aucun logo, aucun visage humain.`

## Notes pour le code
Utilisez un fond papier de riz, éventuellement avec une texture de papier bitmap très légère ; texte en gris encre profond, pas en noir pur. Pour les séparateurs et fonds, préférez un lavis d’encre pâle bitmap aux dégradés CSS. Les illustrations doivent être des bitmaps générés ; ne dessinez pas de paysages en SVG.
