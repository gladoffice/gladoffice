---
id: vhs
dimension: style
name: "Vidéo familiale VHS"
summary: "Un arrêt sur image de cassette familiale des années 1980 et 1990 : image douce en basse résolution, couleurs qui bavent latéralement, parasites de suivi de piste en bas, tons chauds délavés et affichage à l’écran en gros pixels."
swatch: ["#EDE6D6", "#1C1B22", "#C8483E", "#3C8DBC", "#E7B84A"]
tier: full
source: {"prompt":"ed291b4e"}
---

## Technique
Évoquez un enregistrement familial sur cassette, relu sur téléviseur. L’image est douce et peu définie : rouges et bleus débordent un peu à droite de leurs contours, avec un léger décalage de chrominance entre les canaux. Une bande de parasites de suivi de piste oscille au bord inférieur, l’image tremble légèrement, et de fines lignes horizontales et du grain la traversent. Les tons sont chauds et délavés : hautes lumières crème, noirs relevés, légère dominante verte ou magenta. Montrez des moments ordinaires filmés à main levée, comme une table d’anniversaire ou une plage, dans un cadre imparfait. Pour l’interface, utilisez un affichage à l’écran blanc ou vert aux formes carrées, en police pixel ou à chasse fixe, avec des symboles de lecture et d’enregistrement, par exemple.

## Matière et composition
Recherchez une image douce, chaude et nostalgique. Cadrez en 4:3 entre des bandes latérales foncées, ou laissez le bruit aller jusqu’aux bords. Placez quelques mots dans un coin, dans le style de l’affichage à l’écran, jamais en travers de l’image.

## En appoint
Ne reprenez qu’une bande de parasites de suivi de piste et, dans un coin, un indicateur de lecture aux formes carrées.

## À éviter
L’angoisse, la menace et l’impression qu’une anomalie se cache dans l’image (Horreur analogique) ; le tube incurvé, les points de phosphore et la vitre de l’écran (Écran cathodique) ; les blocs numériques, le tri de pixels et le datamoshing (Glitch art) ; le grain argentique avec des détails nets (photographie argentique) ; la netteté moderne ; les néons cyberpunk ; les logos de chaînes ou de marques réelles ; les faux horodatages lisibles dans les images.

## Modèle de prompt d’image
`Arrêt sur image de {subject} enregistré sur une cassette vidéo familiale des années 1980 ou 1990 : image douce de faible résolution, légère bavure latérale des couleurs, décalage de chrominance, bande de parasites de suivi de piste oscillante au bord inférieur, fines lignes horizontales et grain, tons chauds délavés, noirs relevés et légère dominante colorée, cadrage à main levée un peu incliné, aspect 4:3. Ni texte, ni horodatage, ni logos, ni visages.`

## Notes pour le code
Superposez une texture de bruit et des lignes horizontales répétées à l’image. Décalez légèrement le rouge et le bleu à l’aide de `text-shadow` ou de calques dupliqués. Animez une bande de parasites de suivi de piste qui remonte par petits bonds irréguliers depuis le bas. Utilisez une police pixel ou à chasse fixe pour l’affichage à l’écran. Coupez net et faites sautiller les images d’un ou deux pixels. En mode de réduction des animations, gardez le bruit statique, sans sautillement.
