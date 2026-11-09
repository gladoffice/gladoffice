---
id: photo-bw
dimension: style
name: "Documentaire noir et blanc"
summary: "Des tirages argentiques granuleux en lumière ambiante, avec de vrais noirs et une simplicité honnête."
swatch: ["#F4F4F2", "#141414", "#5C5C5C", "#A3A3A3"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"ab7c0702"}
---

## Technique
Photographiez uniquement en lumière ambiante et tirez en noir et blanc avec une gamme tonale complète : de vrais noirs, des blancs propres et au moins cinq gris distincts entre les deux. Le grain est visible et régulier, comme sur un film rapide. L’image rend compte de ce qui est là ; rien n’est arrangé pour faire joli, rien n’est retouché.

## Matière et composition
Cadrez à hauteur d’œil ou un peu au-dessus, comme un témoin. Utilisez la lumière et l’ombre, pas la couleur, pour détacher le sujet du fond. Laissez de la place d’un côté, dans une zone plus sombre ou plus simple, pour le texte. Gardez les verticales droites sauf si l’angle fait partie de l’histoire. Une seule petite source de lumière, une porte ou une fenêtre, donne son poids à l’image.

## En appoint
N’empruntez que le traitement monochrome granuleux à pleine gamme, pour une ou deux images secondaires.

## À éviter
Les virages sépia ou bleus, les halos HDR, les gris plats sans vrai noir, les faux bords de film, le bruit numérique déguisé en grain, les poses mises en scène.

## Modèle de prompt d’image
`Photographie documentaire en noir et blanc montrant {subject}, avec l’aspect d’un tirage gélatino-argentique, noirs profonds et blancs lumineux, grain de pellicule visible, lumière disponible uniquement, silencieuse et sincère. Pas de texte, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les photos doivent être des images bitmap ; convertissez les sources couleur avec filter: grayscale(1) contrast(1.1) seulement si aucun original monochrome n’existe. Fond blanc ou gris très clair, texte presque noir, et laissez les photos porter toute la tonalité. Évitez les accents de couleur ; s’il en faut un, une seule encre assourdie.
