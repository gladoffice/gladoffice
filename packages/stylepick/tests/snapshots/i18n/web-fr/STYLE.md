# Style visuel

## Direction

Symbolisme, avec une touche de Poésie symboliste ; Neutres et un accent ; Serif très contrasté ; Image d’abord (mise en page), Équilibré (densité) ; Papier ; dans l’ensemble nostalgique, mûr.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Nostalgique** (-1.75) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.
- **Mûr** (-1.42) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.

## Images et illustration

Réalisez les images avec le médium et la technique propres au style choisi. Réservez la photo aux styles photographiques. Le fait de vendre quelque chose ne justifie jamais un recours au réalisme.

### Symbolisme

**Technique.** Placez le sujet dans un crépuscule immobile d’indigo, de violet, de vert sourd et d’or éteint, éclairé par une lumière sans source visible. Entourez l’objet principal d’un halo pâle et doux ou de bandes de lumière concentriques, et disposez autour, comme un ornement, des lys, pavots ou iris stylisés. Peignez lisse, avec des formes un peu plates et rêveuses, sans heure précise. Gardez l’essentiel de l’image sombre et calme, avec un seul point focal pâle.

**En appoint.** N’empruntez qu’une lumière focale pâle au milieu d’un champ violet sombre.

**À éviter.** La lumière du plein jour, l’action agitée, le réalisme quotidien net, les auréoles religieuses sur des figures, l’imagerie d’horreur.

Modèle de prompt d’image (remplacez {subject}) :

`Peinture symboliste de {subject} : palette onirique de crépuscule en indigo, violet et or sourd, immobilité mystérieuse, un doux halo décoratif de lumière pâle autour du sujet, lis et pavots stylisés, formes lisses et plates. Pas de texte, pas de logo, pas de visage, pas de figure religieuse.`

### Style d’appoint : Poésie symboliste

N’empruntez au style d’appoint que ceci : N’empruntez qu’un objet emblématique, lys ou miroir, qui se dissout dans la brume violette.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Neutres et un accent.** Construisez la page avec des neutres teintés : fond, panneaux et texte dans une même famille calme. Réservez l’unique accent à la chose la plus importante de chaque vue, comme le bouton principal, un chiffre clé ou un détail d’illustration. Gardez l’accent identique partout pour qu’il devienne un signal. À éviter : Un second accent qui s’invite, l’accent employé comme décor, de grands fonds d’accent, un gris sans aucune température.

**Clair.** Utilisez des couleurs claires et aériennes pour les grandes zones et des versions un peu plus profondes pour les accents et boutons. Gardez le texte foncé pour le contraste. La palette convient aux scènes de jour et aux interfaces amicales ; associez-la à une typographie nette et à des ombres douces. À éviter : Des tons moyens boueux, des accents très foncés qui alourdissent, trop de couleurs à la fois.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#F0FAF2` | `oklch(0.975 0.015 152)` | 60% |
| Panneau | `#E0EEE2` | `oklch(0.935 0.022 150)` | 20% |
| Texte | `#101F13` | `oklch(0.221 0.031 150)` | — |
| Texte secondaire | `#606E62` | `oklch(0.523 0.025 149)` | — |
| Accent | `#5A9E6A` | `oklch(0.64 0.104 150)` | 10% |
| Second accent | `#4E594F` | `oklch(0.451 0.021 148)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#0D160F` | `oklch(0.189 0.019 151)` | 60% |
| Panneau | `#1B241D` | `oklch(0.249 0.018 152)` | 20% |
| Texte | `#E4EEE6` | `oklch(0.939 0.015 152)` | — |
| Texte secondaire | `#7C837D` | `oklch(0.602 0.012 150)` | — |
| Accent | `#66AB76` | `oklch(0.681 0.105 150)` | 10% |
| Second accent | `#909C91` | `oklch(0.68 0.021 148)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 16.02 | 15.52 |
| ink / panel | 14.26 | 13.42 |
| ink2 / ground | 5.04 | 4.74 |
| accent / ground | 3.01 | 6.72 |
| accent2 / ground | 6.86 | 6.45 |

### Couleurs d’état

- Succès: `#417C44` / `#74B075`
- Avertissement: `#95681C` / `#C5954F`
- Erreur: `#A95A54` / `#D8847D`
- Information: `#3D75AC` / `#6AA3DD`

### Couleurs de graphiques

- Catégorielles: `#357948` `#43B6C9` `#5265A5` `#CA8CC4` `#9C4F44` `#BEA252`
- Séquentielles: `#DAEEDE` `#B1D1B7` `#88B591` `#60996C` `#347D48` `#00612A` `#00421A`
- Divergentes: `#0A5727` `#3F8250` `#89B090` `#E3EAE4` `#BC97B7` `#945A8E` `#663062`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Serif très contrasté.** Utilisez Gloock pour le titrage en grande taille seulement et Newsreader pour le texte, avec Source Han Serif Heavy pour les titres chinois. Les déliés ont besoin de taille et d’un bon contraste pour survivre, gardez donc un titrage grand et sur des fonds calmes. À éviter : Le didone en petit corps, sur des images chargées ou des fonds peu contrastés, comme texte courant.

- Titrage: Gloock
- Texte: Newsreader
- Association chinoise: Source Han Serif SC Heavy / Source Han Serif SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Arrondi peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.367) :

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Mise en page et espacements

**Image d’abord.** Ouvrez avec des images en grands cadres ou une grille de quelques pièces, et rassemblez le texte en un petit groupe bien aligné dans un coin ou sous les images. Les légendes sont courtes. Cette mise en page convient aux portfolios, aux produits très visuels et aux vitrines. À éviter : Un texte minuscule illisible, trop d’images de même taille, un décor qui rivalise avec les images.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 7/10, densité 5/10, énergie 6/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Papier.** Donnez aux cartes un rayon de 4 px, une bordure fine légèrement irrégulière (un filtre de turbulence SVG) et une ombre très légère. Superposez une discrète texture de grain de papier sur les panneaux. Le résultat paraît fait main et tactile sans être brouillon. À éviter : Des textures lourdes qui gênent la lecture, des bordures numériques parfaitement nettes, des reflets brillants.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Animation

**Spectacle.** Dépensez toute l’animation sur un élément signature, comme un fond génératif, un objet 3D ou un récit au défilement, et gardez l’animation d’interface minimale. Chargement, défilement et survol forment une seule chorégraphie. Avec la réduction des animations, la signature devient une image fixe soignée. À éviter : Des effets épars partout, une animation sans rôle, ignorer la réduction des animations.

- duration: 600ms
- easing: `cubic-bezier(0.16, 1, 0.3, 1)`
- enter: one signature element; everything else opacity only

Technique signature : Tracé et morphing SVG. Fiche : https://byeskills.com/fr/design/svg-animation
Méthode complète pour une page vitrine : https://byeskills.com/fr/design/showcase-site

Animez des traits SVG qui se dessinent, des formes qui se transforment entre deux états ou des masques qui révèlent des images. Gardez peu de tracés et utilisez la palette de la page et une seule épaisseur de trait. Contrôlez la qualité du rendu comme pour toute illustration SVG. Jouez le tracé une fois à l’entrée plutôt qu’en boucle. À éviter : Des centaines de petits tracés, des épaisseurs incohérentes, des morphings entre formes sans rapport.

Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.

## Ton des textes

- Phrases courtes ou moyennes, tout en suggestion, à une première personne qui parle à peine d’elle-même. Préférez les correspondances entre les sens, le son et la couleur, et taisez le sens. Rythme lent et musical, voyelles qui se répondent. Évitez l’explication et l’affirmation plate. Exemple : La cloche du soir s’enfonce dans l’étang, et les lys en prennent la couleur.
- Un ton chaleureux de conteur. Des souvenirs concrets et des mots d’époque, sans parodie.
- Posé et connaisseur. Des phrases complètes, un vocabulaire précis, pas de langage enfantin ni d’argot.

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
- Dès le premier écran, expliquez dans le langage visuel du style de quoi il s’agit et pourquoi cela compte. Montrez une seule action principale.
- Concevez pour chaque élément interactif les états d’erreur, de vide, de chargement, de désactivation, de focus et de survol.
- Placez le libellé de chaque champ au-dessus de celui-ci. Indiquez précisément ce que produit un clic dans le texte du bouton. À la largeur d’un écran d’ordinateur, gardez ce texte sur une seule ligne.
- Sur téléphone, ramenez la page à une seule colonne bien ordonnée.
- Respectez prefers-reduced-motion.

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
- Concentrez l’animation en un seul moment chorégraphié au service d’un état, d’un retour visuel après une interaction, du récit ou de la hiérarchie. Partez d’un élément déjà visible et ralentissez progressivement en fin de mouvement. Les styles à l’animation ludique peuvent en employer davantage.
- Soignez les détails qu’on oublie facilement : les chiffres tabulaires dans les nombres, le soulignement des liens, les barres de défilement, les contours de focus et la sélection de texte.
- Gardez un seul thème par page.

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
- Maintenez la saturation des couleurs sous environ 80 %.
- Donnez à chaque vue un seul élément dominant.

Jamais, quel que soit le style :

- Tout visuel tiré de rites ou de savoirs autochtones à accès restreint, et toute peinture religieuse : peinture à points et motifs sacrés des Aborigènes d’Australie, nierika des Huichols, thangkas, tatouages māoris tā moko, parures sacrées et peintures de sable des peuples autochtones d’Amérique du Nord.
- Bouddhas, divinités, textes sacrés ou icônes religieuses utilisés comme décor. Empruntez aux ornements thaïs, de Dunhuang et byzantins leurs couleurs, leurs lignes et leurs motifs, en écartant leurs figures sacrées.
- Symboles de haine ou de militarisme : drapeau confédéré, croix gammée sous toutes ses formes, rayons du drapeau du Soleil levant et runes nordiques telles que les utilisent les extrémistes.
- Slogans et emblèmes de partis et autres formes de propagande politique. Ne reprenez des mosaïques soviétiques, du réalisme socialiste et du constructivisme que les couleurs et la composition.
- Marques réelles, personnages protégés par le droit d’auteur et manière personnelle de tout artiste vivant. Référez-vous aux techniques, aux régions, aux époques et aux mouvements, jamais aux personnes.

## Images de référence

- `refs/pinscreen--scene.webp` https://byeskills.com/design/stimuli/img/pinscreen--scene.webp: Écran d’épingles (scene)
- `refs/crt-screen--scene.webp` https://byeskills.com/design/stimuli/img/crt-screen--scene.webp: Écran cathodique (scene)
- `refs/symbolism--still.webp` https://byeskills.com/design/stimuli/img/symbolism--still.webp: Symbolisme (still)
- `refs/shadow-puppet--still.webp` https://byeskills.com/design/stimuli/img/shadow-puppet--still.webp: Théâtre d’ombres (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
