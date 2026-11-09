---
id: xerox-zine
dimension: style
name: "Fanzine photocopié"
summary: "Un toner très contrasté, des mouchetures et des bords découpés et collés, fait vite et pas cher sur une photocopieuse."
swatch: ["#F2F2EE", "#0A0A0A", "#8C8C8C", "#D7262E"]
winsBack: [pure-black]
finish: [matte]
tier: full
source: {"prompt":"0d38dd54"}
---

## Technique
Tout a l’air photocopié : du toner noir sur papier blanc bon marché, les tons moyens écrasés en noir ou en blanc. Les images sont découpées aux ciseaux puis collées, si bien que les bords se voient et penchent un peu. Le bruit du copieur ajoute des mouchetures, des traînées et des bords sombres là où le capot était ouvert. Assemblez des morceaux de sources différentes à des échelles différentes.

## Matière et composition
Le contraste est extrême et les textures rugueuses. Superposez les morceaux à de légers angles et laissez voir les ombres du ruban ou de la colle sur les bords. Remplissez densément un côté et laissez l’autre presque blanc pour le texte, posé comme tapé à la machine ou collé. Une seule forme rouge façon tampon peut être l’unique couleur. Répétez une image à deux tailles, ou photocopiez-la deux fois pour que la seconde génération soit plus noire et plus rugueuse.

## En appoint
N’empruntez qu’une bande de toner moucheté ou un bord de papier découpé.

## À éviter
Les dégradés lisses, les formes vectorielles propres, la quadrichromie, le texte lisible dans les images, le collage numérique léché.

## Modèle de prompt d’image
`Page de fanzine photocopié montrant {subject} : texture de toner noir et blanc très contrastée, taches et traînées, bords de collage découpés en légers angles, papier blanc bon marché. Pas de texte lisible, pas de logo, pas de personne, pas de visage.`

## Notes pour le code
Les images doivent être des bitmaps. Dans l’interface, utilisez le noir pur et le blanc cassé, des blocs découpés légèrement pivotés avec transform: rotate(-1deg) et une texture de mouchetures de toner. Une police façon machine à écrire ou une grotesque condensée convient ; un accent rouge au plus.
