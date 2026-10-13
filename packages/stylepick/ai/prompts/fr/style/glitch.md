---
id: glitch
dimension: style
name: "Glitch art"
summary: "Décalages RVB, tri de pixels, blocs corrompus et lignes de balayage : un signal cassé rendu beau."
swatch: ["#0B0B12", "#F2F2F2", "#FF2E63", "#08D9D6", "#7A5CFF"]
winsBack: [cyan-neon-on-black]
finish: [matte]
tier: full
---

## Technique
Partez d’une image claire du sujet et corrompez-la volontairement. Décalez les canaux rouge, vert et bleu de quelques pixels pour que les bords se frangent de couleur. Étalez des bandes horizontales par tri de pixels. Remplacez des rectangles par des blocs déplacés ou répétés, comme un fichier vidéo abîmé. Ajoutez de fines lignes de balayage. Le sujet doit rester reconnaissable sous les dégâts.

## Matière et composition
Les dégâts fonctionnent mieux par bandes : quelques bandes horizontales très déformées et des zones calmes entre elles. Gardez un fond sombre pour que les franges de couleur brillent. Laissez une forme forte intacte comme ancrage. Posez le texte sur une bande calme et non déformée à gauche. Choisissez deux couleurs d’accent pour les franges et désaturez tout le reste, pour que les dégâts paraissent voulus.

## En appoint
N’empruntez qu’un bord décalé en RVB sur un titre ou une image, utilisé une fois.

## À éviter
Tout glitcher jusqu’à faire disparaître le sujet, du texte lisible dans la corruption, du bruit aléatoire sans structure, un scintillement animé permanent.

## Modèle de prompt d’image
`Digital glitch art of {subject}: RGB channel splits, horizontal pixel sorting, datamosh blocks and fine scanlines over a recognisable image, dark background, a few calm undistorted bands. No text, no logos, no people, no faces.`

## Notes pour le code
Les bitmaps générés portent les images principales. De petits effets peuvent être en CSS : deux copies du texte décalées de 2 px en cyan et magenta avec mix-blend-mode: screen. N’animez jamais de scintillement par défaut ; respectez la réduction des animations. La chasse fixe est permise pour les données, pas comme décor.
