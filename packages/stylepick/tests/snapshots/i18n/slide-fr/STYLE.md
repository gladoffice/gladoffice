# Style visuel

## Direction

Gravure sur bois moderne chinoise, avec une touche de Expressionnisme abstrait ; Monochrome ; Serif à l’ancienne ; Dense (mise en page), Équilibré (densité) ; Néo-brutal ; dans l’ensemble audacieux, exagéré.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Audacieux** (+2) : Contraste élevé, couleurs saturées et formes fortes. La lumière est franche. Choisissez deux ou trois couleurs fortes et employez-les en pleine intensité sur de grandes surfaces. Grande typographie, graisses lourdes, blocs de couleur forts et points focaux clairs. Engagez-vous dans une direction. Laissez un élément surdimensionné ancrer chaque vue et alignez fermement le reste dessus.
- **Exagéré** (+1.67) : Contraste fort, couleur saturée, lumière dramatique. Les effets sont visibles et assumés. Répétez le geste le plus audacieux une ou deux fois pour qu’il se lise comme un système. Éléments surdimensionnés, cadrages extrêmes et sauts d’échelle. Remplissez le cadre et poussez fort la hiérarchie. Gardez le texte courant calme pour que le drame reste lisible.
- **Nostalgique** (-1.58) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.
- **Déformé** (+1.08) : Lumière et couleur peuvent être expressives plutôt que physiques : un ciel vert, une ombre rouge. La cohérence à l’intérieur de l’image compte plus que l’exactitude. Choisissez un type de déformation et appliquez-le de façon cohérente sur toute la page. Les proportions s’étirent, la perspective bascule, les formes se brisent en plans. Gardez le sujet reconnaissable même plié. Gardez le texte non déformé et lisible même quand les images se tordent.
- **Mûr** (-1.08) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Gravure sur bois moderne chinoise

**Technique.** Gravez l’image en noir et blanc à la gouge en V et au canif, et imprimez-la sur un papier fin blanc cassé. Contraste dur : grandes masses noires, tailles blanches pour la lumière, hachures parallèles creusées dans le noir pour les demi-teintes. Montrez le travail et la ville par les choses : mains sur des outils, barques, métiers à tisser, ruelles bondées, pluie. Les visages restent simplifiés et anonymes. Composez serré, en diagonales, traces de gouge brutes ; un second bois rouge est permis.

**En appoint.** N’empruntez que les hachures brutes à la gouge dans le noir, avec des tailles blanches.

**À éviter.** Slogans, banderoles et emblèmes de parti, clichés d’affiche au poing levé, bords lisses de vecteur, dégradés gris, mièvrerie.

Modèle de prompt d’image (remplacez {subject}) :

`1930s Chinese modern woodcut style showing {subject}: black-and-white relief print carved with V-gouge and knife, large black masses, white cut lines and gouged parallel hatching, rough visible cut marks, scenes of everyday work, tools, boats and crowded lanes, tight diagonal composition, thin off-white paper. No text, no slogans, no banners, no emblems, no logos.`

### Style d’appoint : Expressionnisme abstrait

N’empruntez au style d’appoint que ceci : N’empruntez qu’une bande de peinture noire éclaboussée et coulée.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Monochrome.** Choisissez une teinte et tirez-en toutes les couleurs : une teinte pâle pour le fond, un palier moyen pour les panneaux, une ombre profonde pour le texte et un palier saturé pour l’emphase. Les neutres portent une trace de la même teinte. La hiérarchie vient de la clarté, vérifiez donc que chaque palier est bien distinct. À éviter : Des paliers trop proches pour être distingués, une teinte étrangère introduite sans nécessité pour les alertes, des neutres gris plats qui cassent la famille.

**Vif.** Utilisez les couleurs vives en blocs nets et en accents là où il faut de l’énergie : appels à l’action, illustrations, bandeaux de section. Associez-les à beaucoup de fond neutre ou de blanc pour qu’elles restent puissantes. Vérifiez le contraste de chaque association de texte. À éviter : Une couleur vive derrière un long texte courant, plusieurs couleurs vives qui se touchent partout, des dégradés entre teintes vives.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#FEF3FA` | `oklch(0.975 0.015 339)` | 60% |
| Panneau | `#F4E4EE` | `oklch(0.934 0.022 340)` | 20% |
| Texte | `#24151F` | `oklch(0.22 0.03 340)` | — |
| Texte secondaire | `#73646E` | `oklch(0.521 0.024 338)` | — |
| Accent | `#E159BB` | `oklch(0.67 0.2 340)` | 10% |
| Second accent | `#8A2470` | `oklch(0.449 0.16 340)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#1A1017` | `oklch(0.189 0.021 338)` | 60% |
| Panneau | `#281E25` | `oklch(0.25 0.02 337)` | 20% |
| Texte | `#F3E7EE` | `oklch(0.939 0.016 341)` | — |
| Texte secondaire | `#867E83` | `oklch(0.602 0.012 340)` | — |
| Accent | `#E45CBE` | `oklch(0.679 0.2 340)` | 10% |
| Second accent | `#D76CB7` | `oklch(0.68 0.161 340)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 16.15 | 15.46 |
| ink / panel | 14.29 | 13.42 |
| ink2 / ground | 5.14 | 4.71 |
| accent / ground | 3.06 | 5.81 |
| accent2 / ground | 7.56 | 5.94 |

### Couleurs d’état

- Succès: `#008320` / `#20B339`
- Avertissement: `#986600` / `#C78600`
- Erreur: `#D42F34` / `#F85452`
- Information: `#0071C3` / `#1999FF`

### Couleurs de graphiques

- Catégorielles: `#A43687` `#FB794A` `#786A00` `#00C381` `#00758F` `#9498FF`
- Séquentielles: `#F7E1EE` `#DFBBD2` `#C697B6` `#AE739A` `#955080` `#7C2C66` `#60004C`
- Divergentes: `#7D0563` `#AE4090` `#D08BB9` `#EDE5EA` `#67B88F` `#008758` `#005636`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Serif à l’ancienne.** Composez les titres en Newsreader et le texte en Literata, avec Source Han Serif pour le chinois. Le texte courant est confortable entre 17 et 19 px avec un interlignage généreux. Utilisez l’italique pour l’emphase et les petites tailles optiques pour les légendes. Il convient aux pages de lecture, à la culture et au patrimoine. À éviter : Le serif ancien comme costume « premium » partout, un interlignage serré, le gras pour le texte courant.

- Titrage: Newsreader
- Texte: Literata
- Association chinoise: Source Han Serif SC SemiBold / Source Han Serif SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Titrage rétro peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.4) :

sm 11.4 · base 16 · lg 22.4 · xl 31.4 · 2xl 43.9 · 3xl 61.5 · 4xl 86.1

## Mise en page et espacements

**Dense.** Organisez le contenu en colonnes, listes et cartes claires avec une barre latérale ou une navigation en haut. Utilisez un espacement serré mais régulier et une hiérarchie typographique forte pour que l’information dense reste parcourable. Les images sont petites et d’appui. Utilisez des en-têtes fixes pour les longs tableaux. À éviter : Du texte entassé sans hiérarchie, de l’espace vide décoratif, des cartes imbriquées dans des cartes.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 4/10, densité 6/10, énergie 7/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Néo-brutal.** Utilisez des bordures sombres de 3 px, peu ou pas de rayon et une ombre décalée dure de 4 px dans la couleur du texte. Remplissez les blocs de couleur saturée plate. Gardez la direction et la taille du décalage identiques partout pour que cela se lise comme un système. À éviter : Les ombres floues, des décalages incohérents, une douceur pastel qui affaiblit l’impact.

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

- Direct et assuré. Verbes actifs, phrases courtes, pas de précautions oratoires.
- Des phrases audacieuses et percutantes. Des titres courts, de grandes affirmations seulement quand elles sont vraies.
- Un ton chaleureux de conteur. Des souvenirs concrets et des mots d’époque, sans parodie.
- Des choix de mots ludiques ou étranges, des métaphores inattendues, des phrases au rythme changeant. Gardez un sens clair.
- Posé et connaisseur. Des phrases complètes, un vocabulaire précis, pas de langage enfantin ni d’argot.

## Règles de base

### Obligatoire

- L’univers visuel est déjà choisi par l’utilisateur dans ce document. Ne proposez pas un autre univers visuel et n’en changez pas.
- Avant de commencer, écrivez pour vous une ligne : ce qu’est cette pièce, à qui elle s’adresse, où et sous quelle lumière elle sera utilisée.
- Utilisez telles quelles les valeurs de variation, densité et énergie données dans ce document ; ne les recalculez pas.
- Livrez la pièce complète. Pas d’espaces réservés, pas de « et ainsi de suite », pas de « le reste suit le même modèle ».
- Le texte courant atteint au moins 4,5:1 contre ce qui se trouve réellement derrière lui ; le grand texte (24 px, ou 18,66 px en gras) au moins 3:1.
- Le texte sur les images se pose sur la zone calme de l’image ou sur un voile de la couleur du fond.
- Les niveaux de hiérarchie sont nettement distincts en taille, en graisse ou en couleur, au moins l’un des trois.
- N’espacez jamais les lettres des écritures manuscrites ou scriptes.
- Le chinois, le japonais, le coréen et les autres écritures utilisent une police native adaptée au style ; jamais de carrés de glyphes manquants.
- La longueur de ligne du texte courant reste entre 45 et 75 caractères. Le texte courant à l’écran fait environ 16 px, celui des diapositives environ 24 pt, les petits caractères sur papier au moins 8 pt.
- Floutée, l’image laisse lire dans l’ordre l’élément principal, l’élément secondaire et les groupes.
- L’espacement est serré à l’intérieur des groupes et généreux entre eux, avec plus d’espace au-dessus d’un titre qu’en dessous.
- Les pièces en plusieurs parties (sites, présentations, parcours d’app) utilisent plusieurs familles de mise en page, jamais la même sur des pages consécutives, une partie calme après une partie dense, et une vraie fin : une action, un contact ou une date.
- Les images utilisent le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.
- Un seul langage visuel : même médium, même lumière, même étalonnage. Pour les styles de collage, la même méthode de collage.
- Pas de fausses captures de produit faites de rectangles.
- Pas de texte dessiné dans les images, pas de vraies marques, pas de personnes identifiables, pas d’imitation d’un artiste vivant nommé.
- Un logo repose sur une seule idée et reste lisible à 48 px.
- Quand le style autorise l’illustration SVG, chaque SVG passe le contrôle de qualité décrit dans ce document.
- Utilisez un contenu réel et précis : noms, lieux, dates et prix adaptés au public. Jamais de lorem ipsum, de John Doe, d’Acme ou de Nexus.
- N’employez pas de remplissage marketing comme elevate, seamless, unleash, next-gen, revolutionize, empower, supercharge, cutting-edge, world-class ou game-changer, ni leurs équivalents français.
- N’inventez pas de données précises ni d’arguments commerciaux comme des clients, des prix ou des performances ; les données de démonstration sont signalées comme exemples.
- Relisez chaque texte visible et corrigez ce qui est fautif, vague ou mignon mais faux.
- Construisez toute la pièce d’abord, chaque page, état et image, avant d’en juger quoi que ce soit. Relisez-la ensuite une fois face à ce document, listez chaque problème et corrigez-les en une fois. Regardez encore une fois puis arrêtez : deux passes au plus, car le polissage sans fin use le caractère.
- Posez deux questions à la pièce finie : arrêterait-elle quelqu’un qui fait défiler ? Le vrai sujet y est-il visiblement, plutôt qu’un substitut générique ?
- Demandez-vous si le style choisi est exécuté fidèlement, ou s’il a été discrètement corrigé vers plus institutionnel, plus réaliste ou plus retenu que ce que l’utilisateur a choisi. Si c’est le cas, remettez le style choisi.
- Chaque diapositive a une seule tâche : une idée, un graphique ou une image avec un seul propos, pour que le public ne lise et n’écoute jamais deux choses à la fois.
- Les notes de l’orateur portent ce que la diapositive ne dit pas, pour qu’elle reste dépouillée.
- Les graphiques sont tracés à partir des vraies proportions, avec des étiquettes directement sur les données plutôt qu’une légende à décoder.
- Le texte des diapositives fait environ 24 pt ou plus, lisible du fond de la salle.

### Par défaut

En cas de conflit avec le style choisi ci-dessus, le style choisi l’emporte.

- Nommez un geste signature, la seule chose qu’on décrira une heure plus tard, et dépensez-y votre audace. Pour les styles denses ou de collage, la signature peut être la plénitude elle-même.
- Entre raffiné et affirmé, choisissez l’affirmé, sauf si le tempérament choisi est retenu ou doux ; alors le raffinement l’emporte.
- Choisissez clair ou sombre selon la vraie scène d’usage ; ce document donne déjà un mode par défaut et les deux jeux.
- Laissez la couleur occuper des zones entières plutôt que de petits accents dispersés, sauf si le style choisi repose sur la couleur dispersée.
- Gardez un accent verrouillé et identique partout, sauf si la structure comporte plusieurs accents par nature.
- Gardez la saturation sous environ 80 %, sauf si la tonalité choisie est vive ou néon ou le tempérament exagéré.
- Sur un champ coloré, tirez le texte secondaire de la teinte de ce champ plutôt que d’un gris générique.
- Sans choix de l’utilisateur, évitez les dégradés violet vers bleu, le néon sur presque noir, les lueurs, le texte en dégradé, le verre décoratif, les fonds noir pur et l’association fond crème, serif très contrasté et terre cuite. Les couleurs choisies par l’utilisateur dans ce document ne sont jamais limitées par ces rappels.
- Chaque niveau fait environ 1,3 fois le suivant, le titre souvent deux à trois fois le texte.
- Les titres tiennent sur deux ou trois lignes au plus.
- L’approche du titrage se situe entre −0,01 et −0,03 em, sauf si la police a son propre espacement, comme les polices pixel ou rétro condensées.
- Si vous ajoutez une police au-delà de celles données ici, évitez les choix réflexes (Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins).
- Utilisez une voix de titrage, une police de texte et au plus une police d’accent, et marquez l’emphase avec l’italique ou le gras de la même famille.
- Réservez la chasse fixe au code, aux données et aux mesures, sauf pour les styles terminal ou micro-informatique.
- L’ouverture énonce l’idée à l’échelle qu’a le sujet dans la vie plutôt qu’un en-tête générique, sauf pour les mises en page denses.
- Un geste dominant par vue ; pour les styles maximalistes ou à autocollants, un centre visuel à la place.
- Préférez l’équilibre asymétrique, sauf si la mise en page choisie est centrée ou si le style repose sur la symétrie.
- N’imbriquez pas de cartes et ne bâtissez pas la structure sur des rangées de cartes identiques icône, titre et texte, sauf si le style choisi le fait exprès.
- Une grille a autant de cellules que de contenus ; les styles suisse ou Bauhaus peuvent utiliser des cellules vides dans la composition.
- Les images sont précises et viennent du monde matériel du sujet, sauf si le style est abstrait ou surréaliste.
- Incluez au moins une image à la composition audacieuse, sauf si le tempérament est retenu ou doux.
- Évitez les cliparts faits de formes simples et les dégradés ou taches à la place des images, sauf si le style choisi repose sur des formes simples ou des champs de couleur.
- Évitez les symboles de logo génériques comme les éclairs, blasons, étincelles ou animaux pris au hasard, sauf si le style appelle des écussons ou des marques ludiques.
- Évitez la cadence aphoristique (« Pas un outil. Un partenaire. ») sauf si le style ou la voix littéraire choisis l’emploient.
- Gardez un seul registre par pièce, avec un titre court et une ligne d’appui courte ; les sections tempérament et littérature de ce document fixent la voix.
- Si possible, demandez à un relecteur neuf, qui n’a pas vu la construction, de nommer les trois points les plus faibles. Corrigez exactement ces trois-là et arrêtez.
- Utilisez une seule famille de transitions pour toute la présentation.
- Ne construisez des apparitions progressives que là où l’orateur révèle vraiment quelque chose.
- Laissez aux zones de texte de la place pour une phrase réelle un peu plus longue que le brouillon.

## À ne pas faire

- De fausses captures de produit faites de rectangles
- Du texte dessiné dans les images
- Des marques réelles, des personnes identifiables ou l’imitation d’un artiste vivant nommé dans les images
- Des données précises et des arguments commerciaux inventés (clients, prix, performances)
- Un petit surtitre en capitales espacées au-dessus des titres
- Des numéros de section décoratifs (01 —, 001 · À propos), sauf si l’ordre est une information
- Des mentions de pagination (02 / 06) et de version (v2.0, BETA)
- Des tirets longs ou demi-cadratins comme séparateurs dans un texte anglais ; la ponctuation propre aux autres langues reste permise
- Des enchaînements de mots séparés par des points médians (A · B · C · D)
- Des pastilles d’état décoratives, et des mires ou grilles dessinées seulement pour faire « design »
- Du texte vertical pivoté sur les côtés et des bandeaux de mots décoratifs
- Des étiquettes posées sur les images, et de faux crédits photo décoratifs
- Des rangées de pavés de couleur vides
- Une épaisse bande de couleur sur un côté d’une carte ou d’un encadré
- Des emoji ou des glyphes Unicode à la place des icônes
- Des cartes imbriquées dans des cartes
- Trois cartes identiques ou plus « icône + titre + texte » comme structure principale
- Des cases vides laissées pour compléter une grille
- Du texte en dégradé
- Des halos lumineux et des anneaux colorés sans décalage
- Le dégradé violet vers bleu par défaut (ne s’applique pas aux couleurs choisies ci-dessus)
- Du cyan ou du néon sur un fond presque noir (ne s’applique pas aux couleurs choisies ci-dessus)
- Du verre dépoli décoratif
- Un fond noir pur #000000 (ne s’applique pas aux couleurs choisies ci-dessus)
- La palette « IA de bon goût » : fond crème ou beige, serif très contrasté, accent terre cuite, laiton ou sang-de-bœuf (ne s’applique pas aux couleurs choisies ci-dessus)
- Les polices de titrage réflexes : Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins
- Une police à chasse fixe utilisée comme déguisement « technique »
- Des cliparts faits de formes simples présentés comme des illustrations
- Des dégradés, des aplats ou des tuiles d’icônes à la place d’une image
- Préférer l’asymétrie ; ne centrer que les manifestes, invitations et certificats
- Un seul geste dominant par écran

Jamais, quel que soit le style :

- Les images liées à des rituels religieux autochtones ou à des savoirs restreints : peinture à points et motifs sacrés aborigènes, tā moko maori, peintures de sable et parures sacrées amérindiennes, nierika huichol ; peintures religieuses comme les thangka
- Les icônes religieuses employées comme décor : icônes, bouddhas, divinités, écritures saintes. Dunhuang, Byzance ou l’ornement thaï n’apportent que couleurs, lignes et motifs, jamais de figures sacrées
- Les symboles de haine et militaristes : la croix gammée et ses variantes, les rayons du Soleil levant, le drapeau confédéré, les runes nordiques détournées par des extrémistes
- La propagande politique : emblèmes et slogans de partis. Le constructivisme, le réalisme socialiste et les mosaïques soviétiques n’apportent que composition et couleurs
- Le style personnel d’artistes vivants, les personnages protégés et les marques réelles. Nommer des mouvements, des époques, des régions et des techniques, jamais des personnes

## Images de référence

- `refs/baroque--scene.webp` https://byeskills.com/design/stimuli/img/baroque--scene.webp: Ténébrisme baroque (scene)
- `refs/vejigante-mask--scene.webp` https://byeskills.com/design/stimuli/img/vejigante-mask--scene.webp: Masques de vejigante (scene)
- `refs/underground-comix--still.webp` https://byeskills.com/design/stimuli/img/underground-comix--still.webp: Comix underground (still)
- `refs/photo-lith-print--still.webp` https://byeskills.com/design/stimuli/img/photo-lith-print--still.webp: Tirage lith (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
