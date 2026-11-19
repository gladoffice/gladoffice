---
id: pixel-overworld
dimension: style
name: "RPG en pixels vu de dessus"
summary: "Une carte en tuiles vue de dessus, aux pixels carrés bien nets : herbe, chemins, rivage, maisonnettes aux toits de tuiles rouges, arbres, clôtures, petits personnages sur la grille et boîte de dialogue en bas."
swatch: ["#4F9A48", "#E9C47C", "#4D93D0", "#C3473F", "#3D3654"]
winsBack: []
finish: [matte]
tier: full
source: {"prompt":"cdbd9ae7"}
---

## Technique
Composez une carte en tuiles de 16 pixels en vue de dessus orthogonale : le sol se voit à la verticale, les murs, les arbres, les clôtures et les personnages de face. Alignez sur la grille herbe, chemins de sable, rivage, maisonnettes aux toits de tuiles rouges, arbres, clôtures et panneaux. Joignez les tuiles sans raccord visible. Orientez les portes vers le bas, face au spectateur. Centrez les personnages sur les tuiles : environ une tuile de large pour une et demie de haut. Limitez la palette à seize couleurs, avec une ou deux nuances par matière et un trait d’encre sombre, jamais noir pur.

## Matière et composition
Éclairez depuis le haut à gauche. Sous chaque objet, décalez vers la droite une petite ombre plate plus sombre que le sol. Cadrez un seul écran de village, de chemin ou de côte. Réservez le cinquième inférieur à une boîte de dialogue en 9 zones : panneau sombre, bordure claire de deux pixels et coins crantés. Placez le texte dedans ou sur une étendue calme d’herbe ou d’eau.

## En appoint
Ne reprenez que la boîte de dialogue en 9 zones, ou une bande de tuiles d’herbe et de chemin.

## À éviter
Évitez les vues à 45° et les tuiles en losange (isométrie), les décors peints de profil (jeu d’aventure VGA), les quatre verts et l’aspect LCD (pixel art à quatre nuances), les personnages, monstres, cartes et menus de jeux connus, les pixels flous ou irréguliers, plus de seize couleurs, les tuiles décalées et les portes tournées vers le haut ou le côté.

## Modèle de prompt d’image
`Carte de jeu de rôle en pixel art montrant {subject} : vue de dessus orthogonale, grille de tuiles de 16 pixels, sol vu du haut, murs et arbres de face, herbe, sentiers sablonneux et rivage, maisonnettes aux toits de tuiles rouges et portes vers le bas, arbres et clôtures, 16 couleurs maximum, pixels carrés nets sans anticrénelage, tuiles bord à bord, éclairage en haut à gauche, boîte de dialogue vide encadrée au bas de l’image. Ni texte, ni autre interface, ni logos, visages ou personnages protégés par le droit d’auteur.`

## Notes pour le code
Affichez les images avec `image-rendering: pixelated` à une échelle entière. Étirez la boîte de dialogue avec `border-image` à partir d’un cadre de 3 × 3 pixels pour garder les coins nets. Assemblez tuiles, bâtiments et personnages en vue de dessus de GladOffice. Utilisez une police pixel pour les noms et titres, une sans empattement lisible pour les textes longs.
