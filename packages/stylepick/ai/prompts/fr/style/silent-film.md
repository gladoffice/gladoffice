---
id: silent-film
dimension: style
name: "Cinéma muet"
summary: "Le cinéma des années 1910 et 1920 : du noir et blanc teinté en sépia ou d’une autre couleur, des plans à l’iris, de la poussière, des rayures, du scintillement et des cartons ornementés pour le texte."
swatch: ["#17130F", "#F2E7D0", "#C08F4F", "#5F8296", "#8A7559"]
tier: full
source: {"prompt":"626cc884"}
---

## Technique
Évoquer dans chaque image un photogramme des années 1910 ou 1920 : noir et blanc aux gris doux et nuancés, caméra fixe à hauteur d’œil, lumière uniforme. Teinter toute la scène en ambre ou sépia de jour et en intérieur, en bleu de nuit. Encadrer le plan principal d’un iris noir aux bords flous qui s’ouvre ou se ferme sur le sujet. Réserver le texte aux intertitres entre les plans : carton presque noir, lettres crème centrées et fin cadre à volutes.

## Matière et composition
Évoquer une copie souvent projetée par un grain fin, quelques rayures verticales, des poussières, une exposition irrégulière sur les bords et des angles arrondis. Composer au format 4:3 comme sur une petite scène, en montrant le sujet en entier. Garder les traces d’usure discrètes.

## En appoint
Reprendre un seul intertitre ornementé entre deux sections, ou fermer l’iris sur une seule image.

## À éviter
Éviter les ombres noires tranchées, les stores à lames et les rues mouillées de nuit (Film noir), la plaque de studio à pose figée et reflets métalliques (Daguerréotype, Ferrotype), les images coloriées à la main en plusieurs teintes, les personnages de dessin animé (Animation rubber hose), les motifs géométriques dorés sur laque noire (Art déco), le texte en surimpression, les claps, les bandes de pellicule, le pop-corn, les dégradations qui masquent le sujet et les acteurs ou films réels.

## Modèle de prompt d’image
`Photogramme d’une copie de film muet des années 1920 montrant {subject} : photographie en noir et blanc aux gris orthochromatiques doux, teintée d’un seul ton sépia ou bleu, caméra fixe à hauteur d’œil, éclairage de scène uniforme, iris noir aux bords flous autour de la scène, grain fin, quelques rayures verticales et poussières, exposition légèrement irrégulière, angles de cadre arrondis. Sans texte, sans intertitre, sans logo, sans acteur réel, sans visage.`

## Notes pour le code
Présenter titres et citations sur des cartons presque noirs, avec texte crème centré et cadre à double filet orné de petites volutes SVG dans les angles. Superposer à l’image en niveaux de gris un calque sépia ou bleu en mode de fusion. Ajouter un iris à l’aide d’un masque en dégradé radial (`radial-gradient`). Associer une police de titrage ornementée à empattements, de style ancien ou du début du XXᵉ siècle, à une sérif ancienne et lisible. En animation, ouvrir l’image à l’iris, puis faire apparaître le carton en fondu. Limiter le scintillement à une légère variation de luminosité. Si les animations sont réduites, garder l’iris ouvert et supprimer le scintillement.
