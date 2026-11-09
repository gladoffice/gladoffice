---
id: woodcut
dimension: style
name: "Linogravure et gravure sur bois"
summary: "De grandes formes taillées avec des traces de gouge visibles, du noir plus une couleur d’accompagnement, imprimées à la main."
swatch: ["#F3EEE3", "#141414", "#B3261E", "#6E6A60"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"e94acd0b"}
---

## Technique
Pensez en termes de ce qui est taillé et de ce qui reste. Les grandes surfaces sont soit noir plein, soit papier ; les textures naissent de tailles parallèles de gouge qui suivent la forme, comme les rayons du ciel ou le fil d’un toit. Les bords sont un peu irréguliers, comme les laisse la lame. Utilisez du noir et au plus une couleur d’accompagnement, imprimée avec un second bloc qui ne tombe pas toujours parfaitement en repérage.

## Matière et composition
L’encrage est inégal : certains noirs sont mouchetés là où le papier n’a pas pris l’encre. Gardez des formes grandes et lisibles, et séparez-les par des lignes blanches taillées dans le noir. Composez avec des silhouettes fortes sur le ciel. Laissez à gauche une grande zone non taillée ou à peine taillée pour le texte.

## En appoint
N’empruntez qu’une bande de tailles de gouge parallèles ou une forme taillée comme séparateur.

## À éviter
Les dégradés lisses, le détail photographique fin, les contours numériques d’épaisseur égale, plus de deux encres, un repérage parfait partout.

## Modèle de prompt d’image
`Estampe en relief à la linogravure de {subject} : formes noires audacieuses taillées, traces de gouge visibles, fort contraste, légère irrégularité d’encrage et texture du papier, noir plus une couleur d’appoint en ton direct, par exemple un rouge profond. Pas de texte, pas de logo, pas de personne, pas de visage, pas de signature.`

## Notes pour le code
Les illustrations doivent être des images bitmap générées ; la texture taillée ne survit pas en SVG propre. Prenez la couleur du papier comme fond, le noir pour le texte et la couleur d’accompagnement comme unique accent. Une police de titrage à empattements carrés ou condensée convient aux titres.
