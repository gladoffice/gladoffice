---
id: risograph
dimension: style
name: "Risographie"
summary: "Des encres d’accompagnement fluorescentes et granuleuses, légèrement décalées, qui se superposent en nouvelles couleurs."
swatch: ["#FFF9F0", "#FF48B0", "#0078BF", "#FFE800", "#3B2E5A"]
winsBack: []
finish: [fluorescent]
tier: full
source: {"prompt":"78f3adef"}
---

## Technique
Séparez l’image en deux ou trois encres d’accompagnement, en général un rose fluo, un bleu moyen et un jaune, chacune imprimée en couche plate. Là où les encres se superposent, elles se multiplient en nouvelles couleurs : le rose sur le bleu donne du violet, le jaune sur le bleu du vert. Les couches sont légèrement décalées, si bien que les bords montrent de fins halos d’une seule encre. Les tons naissent de trames granuleuses, pas de dégradés lisses.

## Matière et composition
L’encre se pose granuleuse et un peu inégale sur un papier non couché. Utilisez des formes plates simples et laissez les superpositions faire le modelé. Gardez le papier blanc ou blanc cassé et laissez-le largement visible. Placez le sujet à droite et gardez la gauche en papier nu, avec au plus une teinte pâle, pour le texte.

## En appoint
N’empruntez qu’une forme surimprimée en deux encres, légèrement décalée.

## À éviter
Les dégradés numériques lisses, les contours noirs, plus de trois encres, un repérage parfait, le détail photographique.

## Modèle de prompt d’image
`Impression risographique de {subject} en trois encres directes fluorescentes (rose fluo, bleu moyen, jaune), texture granuleuse, léger défaut de repérage entre les couches, surimpression là où les encres se chevauchent pour créer de nouvelles teintes, formes plates. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les bitmaps générés gardent le mieux le grain. Dans l’interface, simulez la surimpression avec mix-blend-mode: multiply sur des formes plates, décalez une couche de 1 à 2 px pour le défaut de repérage et ajoutez une texture de grain discrète. N’utilisez que les encres ; le texte reste dans une encre foncée, jamais en noir pur.
