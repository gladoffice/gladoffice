# Style visuel

## Direction

Kantha, avec une touche de École du Bengale ; Immersion ; Sans humaniste ; Dense (mise en page), Équilibré (densité) ; Papier ; dans l’ensemble naturel, nostalgique.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Naturel** (-2) : Lumière du jour ou lumière chaude du décor. Les matières sont le bois, le papier, l’argile, le lin, la pierre et les plantes, texture visible. Les couleurs viennent de la terre, des plantes et du temps qu’il fait plutôt que des écrans. Les formes sont irrégulières et asymétriques, comme ce qui pousse. Gardez des bords doux et évitez les grilles parfaites là où elles semblent imposées. Laissez voir textures et légère usure ; la perfection paraît artificielle ici.
- **Nostalgique** (-1.92) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.
- **Doux** (-1.25) : Lumière diffuse, faible contraste et transitions douces. Les couleurs sont assourdies ou pastel. Les accents sont des teintes atténuées de la couleur du fond. Bords arrondis, espacement confortable et rythme lent. Pas de contrastes durs ni d’angles agressifs. L’animation est lente et douce ; rien ne surgit.

## Images et illustration

Réalisez les images avec le médium et la technique propres au style choisi. Réservez la photo aux styles photographiques. Le fait de vendre quelque chose ne justifie jamais un recours au réalisme.

### Kantha

**Technique.** Montrez plusieurs couches de coton fin et lavé, piquées de petits points avant réguliers d’environ deux millimètres. Les rangs suivent le contour de chaque motif puis remplissent le fond en lignes parallèles, et l’étoffe se plisse en fines ondulations. Semez librement une grande fleur centrale, des poissons, des oiseaux, des vrilles et des motifs cachemire, avec de l’air entre eux. Fils rouge passé, indigo, vert et ocre sur crème ou gris clair.

**En appoint.** N’empruntez que des rangs parallèles de petits points avant sur une surface unie.

**À éviter.** Les piqûres droites de machine, le passé plat qui remplace entièrement le matelassage au point avant, le tissu neuf et raide, les couleurs synthétiques vives, les motifs serrés bord à bord.

Modèle de prompt d’image (remplacez {subject}) :

`Courtepointe kantha montrant {subject} : couches de coton lavé et doux maintenues par de denses rangées de petits points avant qui font onduler la surface, fleurs, poissons et vignes brodés, fil rouge, indigo, vert et ocre délavé sur crème. Aucun texte, aucun logo, aucune personne, aucun visage.`

### Style d’appoint : École du Bengale

N’empruntez au style d’appoint que ceci : N’empruntez qu’un lavis brumeux et fondu sur fond crème chaud.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Immersion.** Peignez toute la page de la couleur principale et construisez chaque autre élément à partir de ses teintes et nuances : panneaux un peu plus clairs ou plus foncés, texte très foncé ou très clair de la même teinte. Une complémentaire peut apparaître à un seul petit endroit comme une étincelle. L’effet est immersif et assuré. À éviter : Des panneaux blancs ou gris qui cassent le champ coloré, un texte à faible contraste dans une teinte moyenne, plusieurs accents concurrents.

**Vif.** Utilisez les couleurs vives en blocs nets et en accents là où il faut de l’énergie : appels à l’action, illustrations, bandeaux de section. Associez-les à beaucoup de fond neutre ou de blanc pour qu’elles restent puissantes. Vérifiez le contraste de chaque association de texte. À éviter : Une couleur vive derrière un long texte courant, plusieurs couleurs vives qui se touchent partout, des dégradés entre teintes vives.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#C78600` | `oklch(0.669 0.141 75)` | 60% |
| Panneau | `#B37900` | `oklch(0.62 0.131 75)` | 20% |
| Texte | `#1B150C` | `oklch(0.2 0.019 77)` | — |
| Texte secondaire | `#312B24` | `oklch(0.293 0.015 71)` | — |
| Accent | `#003974` | `oklch(0.35 0.115 255)` | 10% |
| Second accent | `#402800` | `oklch(0.299 0.063 74)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#19130A` | `oklch(0.191 0.019 77)` | 60% |
| Panneau | `#272017` | `oklch(0.249 0.019 74)` | 20% |
| Texte | `#F1EAE0` | `oklch(0.94 0.015 77)` | — |
| Texte secondaire | `#858079` | `oklch(0.602 0.012 77)` | — |
| Accent | `#669BDE` | `oklch(0.681 0.115 255)` | 10% |
| Second accent | `#B0936C` | `oklch(0.68 0.064 75)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 5.90 | 15.44 |
| ink / panel | 4.88 | 13.47 |
| ink2 / ground | 4.55 | 4.71 |
| accent / ground | 3.72 | 6.42 |
| accent2 / ground | 4.49 | 6.35 |

### Couleurs d’état

- Succès: `#003307` / `#20B339`
- Avertissement: `#3D2600` / `#C78600`
- Erreur: `#61000A` / `#F85452`
- Information: `#002D52` / `#1999FF`

### Couleurs de graphiques

- Catégorielles: `#376AA9` `#C08ED6` `#A04A53` `#CF9A4B` `#4B772E` `#2ABBBB`
- Séquentielles: `#DBE9FC` `#B2CAE8` `#8AAAD4` `#638CBF` `#3C6DAA` `#0F4F95` `#00346B`
- Divergentes: `#124783` `#4073B3` `#88A7D0` `#E3E8EF` `#BE9F74` `#986605` `#624000`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Sans humaniste.** Utilisez Alegreya Sans pour les titres et Source Sans 3 pour le texte, avec Source Han Sans pour le chinois. Il se lit naturellement en petit corps et paraît aimable sans être enfantin. Utilisez des graisses moyennes pour les titres et gardez une longueur de ligne confortable. À éviter : Les graisses condensées ou extrêmes, les longs textes en capitales, l’association avec une autre humaniste.

- Titrage: Alegreya Sans
- Texte: Source Sans 3
- Association chinoise: Source Han Sans SC Medium / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Égyptienne peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.333) :

sm 12 · base 16 · lg 21.3 · xl 28.4 · 2xl 37.9 · 3xl 50.5 · 4xl 67.3

## Mise en page et espacements

**Dense.** Organisez le contenu en colonnes, listes et cartes claires avec une barre latérale ou une navigation en haut. Utilisez un espacement serré mais régulier et une hiérarchie typographique forte pour que l’information dense reste parcourable. Les images sont petites et d’appui. Utilisez des en-têtes fixes pour les longs tableaux. À éviter : Du texte entassé sans hiérarchie, de l’espace vide décoratif, des cartes imbriquées dans des cartes.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 4/10, densité 6/10, énergie 5/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Papier.** Donnez aux cartes un rayon de 4 px, une bordure fine légèrement irrégulière (un filtre de turbulence SVG) et une ombre très légère. Superposez une discrète texture de grain de papier sur les panneaux. Le résultat paraît fait main et tactile sans être brouillon. À éviter : Des textures lourdes qui gênent la lecture, des bordures numériques parfaitement nettes, des reflets brillants.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Animation

**Image par image.** Animez avec un minutage steps(4) pour que le mouvement paraisse image par image, et ajoutez à l’entrée une infime rotation d’environ un degré à graine fixe. Cela paraît fait main, comme une animation de papier ou de pâte. Réservez-le aux entrées et aux petits accents. À éviter : Une interpolation lisse qui casse l’effet, une rotation aléatoire à chaque rendu, de longues séquences.

- duration: 400ms
- easing: `steps(4)`
- enter: opacity, rotate(±1deg) seeded

Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.

## Ton des textes

- Des mots concrets et sensoriels : odeur, texture, saison. Évitez le jargon et le vernis technique.
- Un ton chaleureux de conteur. Des souvenirs concrets et des mots d’époque, sans parodie.
- Bienveillant, rassurant et patient. Des invitations plutôt que des ordres.

## Règles de base

### Obligatoire

- Prenez le style, le style d’accent et le Tempérament ci-dessus comme cahier des charges de l’utilisateur. Restez dans cet univers visuel et ne glissez jamais vers une version plus prudente, plus institutionnelle, plus réaliste ou plus discrète que celle choisie.
- Avant la première mise en page, notez pour vous en une ligne le livrable, son public, ainsi que le lieu et la lumière dans lesquels il sera vu (une projection dans une salle éclairée, un téléphone dans un train, une feuille punaisée au mur).
- Appliquez à l’identique les trois réglages ci-dessus, variation, densité et énergie, sans les ramener vers le milieu.
- Livrez le résultat complet, avec toutes les pages, tous les écrans, toutes les sections et toutes les images nécessaires. Ne laissez aucun contenu provisoire ni mention comme « etc. » ou « suite ici ».
- Suivez les critères WCAG. Mesurez le contraste sur la couleur qui se trouve juste derrière le texte, indépendamment du fond de page. Exigez au moins 4.5:1 pour le texte courant et 3:1 pour les grands caractères (à partir de 24 px, ou de 18.66 px en gras).
- Sur une photo ou une illustration, placez le texte sur une zone calme et uniforme ou sur un voile de la couleur du fond. Respectez le seuil de contraste même à l’endroit le plus chargé de l’image.
- Distinguez deux niveaux voisins par le corps, la graisse, la couleur ou plusieurs de ces critères. S’ils se présentent exactement de la même façon, ils ne forment qu’un seul niveau.
- N’augmentez jamais l’approche des polices script ou manuscrites.
- Pour un texte non latin, utilisez une police conçue pour son système d’écriture. Aucun caractère ne doit s’afficher sous forme de carré de remplacement.
- Limitez le texte courant à 45-75 caractères par ligne.
- Prévoyez des corps minimaux d’environ 16 px pour le texte courant à l’écran et d’environ 24 pt sur les diapositives. Ne descendez jamais sous 8 pt à l’impression.
- Floutez la page ou plissez les yeux. Vous devez encore distinguer, dans cet ordre, l’élément principal, le second et les groupes.
- Montrez ce qui va ensemble par l’espacement. Serrez les éléments d’un groupe, espacez les groupes et rapprochez chaque titre du texte qu’il introduit davantage que du texte qui le précède.
- Dans un livrable de plusieurs pages, changez la mise en page d’une page à l’autre pour qu’aucune paire de pages consécutives n’ait la même. Faites suivre chaque page dense d’une page plus calme.
- Terminez un livrable de plusieurs pages par quelque chose de concret, comme une date, un contact ou une prochaine étape.
- Réalisez chaque image avec le médium et la technique du style choisi. Réservez les photos aux styles photographiques. Un projet commercial ne justifie pas de glisser vers le réalisme des banques d’images.
- Gardez le même langage visuel dans tout le livrable. Utilisez un seul médium, un seul type de lumière et un seul traitement colorimétrique. En collage, utilisez aussi une seule méthode de découpe et d’assemblage.
- Gardez les images générées sans texte. Ne montrez ni marques réelles ni personnes identifiables. N’imitez pas la manière d’un artiste vivant en le nommant et ne fabriquez pas de fausses captures d’écran de produits en assemblant des rectangles.
- Montrez dans l’image principale le sujet lui-même, l’objet ou l’activité dont traite le livrable. Représentez-le selon les codes du style et donnez-lui assez de place pour qu’il reste reconnaissable quand l’image fait 300 px de large. Les décors typiques du style peuvent encadrer le sujet sans jamais le remplacer.
- Construisez le logo autour d’une seule idée et vérifiez qu’il reste reconnaissable à 48 px de large. Utilisez des illustrations SVG seulement si le style le permet et soumettez chacune au contrôle SVG de ce document.
- Écrivez un contenu réel et adapté à son public, avec les vrais prix, dates, lieux et noms. Écartez le texte de remplissage et les noms génériques utilisés comme bouche-trous.
- Écartez les formules marketing creuses comme « sans friction », « libérez le potentiel », « sublimez », « donnez les moyens d’agir », « révolutionnez », « à la pointe », « passez au niveau supérieur » et « changez la donne ».
- Ne publiez de chiffres précis, de récompenses, de résultats de référence et de nombres de clients que si l’utilisateur les a fournis. Signalez clairement toute donnée utilisée à titre d’exemple par la mention « exemple ».
- Utilisez la langue indiquée par l’utilisateur. À défaut, reprenez celle du texte qu’il a fourni, puis, en l’absence de texte, celle de sa demande, même si le sujet se situe à l’étranger. Ne changez pas de langue de votre propre initiative.
- Relisez tout ce que le public peut voir, y compris les pieds de page, les légendes, les libellés et les boutons.
- Terminez l’ensemble du livrable, avec toutes ses pages, tous ses états et toutes ses images, avant de l’évaluer. Comparez-le à ce document en un seul passage, relevez tous les défauts et corrigez-les en une fois. Relisez encore une fois, puis arrêtez-vous. Un troisième passage ne ferait qu’affadir le style.
- Vérifiez deux choses à la relecture : une personne qui passe devant s’arrêterait-elle ? Le vrai sujet est-il visible, sans être remplacé par un élément générique ?
- Vérifiez aussi si le style choisi par l’utilisateur a dérivé vers une version plus prudente. Si c’est le cas, rétablissez-le aux endroits concernés.
- Si un dessin ou un trait traverse du texte, déplacez-le ou redimensionnez-le. Gardez cet élément et réutilisez l’espace ainsi libéré.
- Donnez à chaque diapositive une seule fonction. Présentez une idée ou faites passer un seul message avec un graphique ou une image. Placez tout ce que la diapositive écarte dans les notes de présentation.
- Tracez les graphiques en respectant les proportions réelles. Placez les libellés directement sur les données, sans passer par une légende.
- Ne descendez pas sous 24 pt environ pour le texte courant.
- Faites des chiffres de l’utilisateur le visuel, en grand et dans leurs proportions réelles. Pour un dénombrement, dessinez autant de marques que d’unités. Pour des parts, utilisez une grille de carrés.
- Placez une seconde masse visuelle à côté de chaque titre. Les deux doivent occuper ensemble environ les deux tiers de la diapositive.

### Par défaut

En cas de conflit avec le style choisi ci-dessus, le style choisi l’emporte.

- Choisissez un seul élément signature qui reste en mémoire, par exemple une figure surdimensionnée, un objet dessiné, un cadrage marquant ou un aplat de couleur. Concentrez l’audace sur cet élément. Dans un collage ou un style dense, la densité peut tenir ce rôle.
- Si vous hésitez entre une solution prudente et un parti pris affirmé, optez pour le second, sauf si le Tempérament ci-dessus est retenu ou doux.
- Choisissez le mode clair ou sombre selon les conditions de consultation. Les deux palettes et le mode de préférence sont indiqués plus haut. Reprenez la palette correspondante telle quelle.
- Réservez la couleur aux grandes surfaces, comme un bandeau, un aplat ou un fond entier. Évitez de disperser de petites touches, sauf si le style repose précisément sur cette dispersion.
- Utilisez une seule couleur d’accent et gardez exactement la même valeur partout, sauf si la palette ci-dessus a été conçue avec plusieurs accents.
- Maintenez la saturation sous environ 80 %, sauf pour les tons vifs ou néon ou si le Tempérament choisi est exagéré.
- Sur un aplat coloré, composez le texte secondaire dans une nuance plus claire ou plus sombre de cet aplat. Écartez le gris neutre.
- Si l’utilisateur n’a choisi aucune couleur, évitez les clichés chromatiques des créations générées signalés dans la liste ci-dessous. Les couleurs choisies par l’utilisateur échappent à toutes les règles de cette section.
- Échelonnez les corps avec un rapport proche de 1.3. Un titre fait généralement deux à trois fois le corps du texte courant.
- Limitez un titre à trois lignes, de préférence deux.
- Resserrez légèrement l’approche des grands corps (de -0.01 à -0.03 em), sauf pour les polices dont l’espacement fait partie du dessin, comme les caractères rétro condensés ou pixel.
- Si vous ajoutez une police à celles déjà fournies, écartez Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Playfair Display et Space Grotesk.
- Limitez-vous à une police pour les grands textes, une de texte courant et au plus une d’accent. Pour mettre en valeur, utilisez l’italique ou le gras au sein de la famille.
- Réservez les polices à chasse fixe aux mesures, aux données et au code, sauf dans les styles inspirés des terminaux ou des débuts de l’informatique.
- Sauf dans les mises en page denses en informations, présentez d’emblée l’idée à son échelle réelle (un arbre sur toute sa hauteur, une main à taille réelle). Évitez l’en-tête passe-partout.
- Faites dominer un seul élément par vue. Dans les styles maximalistes ou à base d’autocollants, prévoyez un seul centre visuel.
- Équilibrez la composition par l’asymétrie, sauf si le style est symétrique ou la mise en page centrée.
- Évitez de structurer le contenu avec des cartes imbriquées ou une rangée de cartes identiques contenant chacune une icône, un titre et du texte, sauf si c’est le principe même du style.
- Prévoyez une cellule par élément de contenu dans la grille, sans cellule de remplissage. Les styles suisse et Bauhaus peuvent laisser des cellules vides à dessein.
- Montrez des éléments concrets de l’environnement réel du sujet, comme l’outil, la pièce, la plante ou la machine réellement en jeu. Les styles abstraits et surréalistes font exception.
- Composez au moins une image avec audace, par exemple avec un cadrage serré, un angle inhabituel ou une grande échelle, sauf si le Tempérament est retenu ou doux.
- Dessinez les objets de façon à rendre leur construction visible. Ne les réduisez pas à des symboles faits de formes élémentaires, de dégradés ou de taches informes, sauf dans les styles à base d’aplats ou de formes géométriques simples.
- Écartez des logos les signes convenus comme l’ampoule, la virgule dynamique, les anneaux entrelacés, le globe ou la flèche vers le haut, sauf si le style appelle des signes ludiques ou des emblèmes de type badge.
- Évitez les slogans hachés en deux fragments, sauf si le ton du style repose sur cette tournure.
- Gardez le même registre partout. Faites suivre un titre court d’une seule ligne d’appui, elle aussi brève.
- Réglez la voix sur les sections « Ton des textes » et « Tempérament » ci-dessus.
- Si une personne extérieure à la réalisation peut relire le livrable, demandez-lui de relever les trois points les plus faibles. Corrigez ces trois points et terminez.
- Employez une seule famille de transitions dans toute la présentation.
- N’ajoutez une apparition progressive que si la personne qui présente révèle réellement quelque chose par étapes.
- Dimensionnez chaque zone de texte pour qu’une ligne du texte définitif un peu plus longue que le brouillon y tienne encore.

## À ne pas faire

- Fausses captures d’écran de produits assemblées à partir de rectangles
- Texte dessiné dans les images générées
- Marques réelles, personnes identifiables et imitation de la manière d’un artiste vivant en le nommant
- Chiffres précis et allégations commerciales inventés, comme des nombres de clients, des récompenses ou des résultats de référence
- Minuscules libellés en capitales à l’approche élargie au-dessus des titres
- Numéros de section décoratifs comme « 01 — » quand l’ordre ne transmet aucune information
- Mentions de version comme v2.0 ou BETA et compteurs de page comme « 02 / 06 » utilisés comme ornements
- Tirets cadratins et demi-cadratins qui séparent des segments de phrase dans un texte anglais (les autres langues gardent leur ponctuation, comme le —— chinois)
- Bandes de mots reliés par des points médians
- Pastilles de statut, réticules et lignes de grille purement décoratifs
- Textes latéraux tournés à la verticale et bandeaux de mots décoratifs
- Étiquettes en forme de pilule par-dessus les images et crédits photo inventés pour faire joli
- Rangées de blocs colorés vides
- Ombres portées décalées à bord net, sans flou
- Épaisse bande de couleur le long d’un bord d’un encadré ou d’une carte
- Émojis ou symboles Unicode à la place d’icônes
- Cartes imbriquées dans d’autres cartes
- Structure principale faite d’au moins trois cartes identiques contenant chacune une icône, un titre et du texte
- Cellules vides laissées dans le seul but de compléter une ligne de grille
- Texte rempli d’un dégradé
- Halos lumineux et anneaux colorés sans décalage
- Dégradé violet-bleu convenu (ne s’applique pas aux couleurs choisies ci-dessus)
- Cyan ou couleurs néon sur fond presque noir (ne s’applique pas aux couleurs choisies ci-dessus)
- Panneaux en verre dépoli purement décoratifs
- Fond noir pur #000000 (ne s’applique pas aux couleurs choisies ci-dessus)
- Recette « élégante » par défaut des créations générées : fond crème ou beige, police à empattements aux pleins et déliés très contrastés et accent sang-de-bœuf, laiton ou terre cuite (ne s’applique pas aux couleurs choisies ci-dessus)
- Polices par défaut surexploitées : Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Playfair Display et Space Grotesk
- Caractères à chasse fixe utilisés uniquement pour donner un air technique
- Cliparts assemblés à partir de formes élémentaires et présentés comme des illustrations
- Vignettes à icônes, aplats ou dégradés à la place d’une image
- Équilibrez les mises en page par l’asymétrie. Réservez le centrage aux certificats, aux invitations et aux manifestes.
- Donnez à chaque vue un seul élément dominant.

Jamais, quel que soit le style :

- Tout visuel tiré de rites ou de savoirs autochtones à accès restreint, et toute peinture religieuse : peinture à points et motifs sacrés des Aborigènes d’Australie, nierika des Huichols, thangkas, tatouages māoris tā moko, parures sacrées et peintures de sable des peuples autochtones d’Amérique du Nord.
- Bouddhas, divinités, textes sacrés ou icônes religieuses utilisés comme décor. Empruntez aux ornements thaïs, de Dunhuang et byzantins leurs couleurs, leurs lignes et leurs motifs, en écartant leurs figures sacrées.
- Symboles de haine ou de militarisme : drapeau confédéré, croix gammée sous toutes ses formes, rayons du drapeau du Soleil levant et runes nordiques telles que les utilisent les extrémistes.
- Slogans et emblèmes de partis et autres formes de propagande politique. Ne reprenez des mosaïques soviétiques, du réalisme socialiste et du constructivisme que les couleurs et la composition.
- Marques réelles, personnages protégés par le droit d’auteur et manière personnelle de tout artiste vivant. Référez-vous aux techniques, aux régions, aux époques et aux mouvements, jamais aux personnes.

## Images de référence

- `refs/luminism--scene.webp` https://byeskills.com/design/stimuli/img/luminism--scene.webp: Luminisme américain (scene)
- `refs/lit-sturm-und-drang--scene.webp` https://byeskills.com/design/stimuli/img/lit-sturm-und-drang--scene.webp: Sturm und Drang (scene)
- `refs/samoan-fale--still.webp` https://byeskills.com/design/stimuli/img/samoan-fale--still.webp: Fale samoan (still)
- `refs/anime-pastoral--still.webp` https://byeskills.com/design/stimuli/img/anime-pastoral--still.webp: Décor d’anime pastoral (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
