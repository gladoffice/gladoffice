# Style visuel

## Direction

Métal découpé haïtien, avec une touche de Panneaux sculptés toraja ; Monochrome ; Sans humaniste ; Dense (mise en page), Équilibré (densité) ; Néo-brutal ; dans l’ensemble audacieux, exagéré.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Audacieux** (+2) : Contraste élevé, couleurs saturées et formes fortes. La lumière est franche. Choisissez deux ou trois couleurs fortes et employez-les en pleine intensité sur de grandes surfaces. Grande typographie, graisses lourdes, blocs de couleur forts et points focaux clairs. Engagez-vous dans une direction. Laissez un élément surdimensionné ancrer chaque vue et alignez fermement le reste dessus.
- **Exagéré** (+1.5) : Contraste fort, couleur saturée, lumière dramatique. Les effets sont visibles et assumés. Répétez le geste le plus audacieux une ou deux fois pour qu’il se lise comme un système. Éléments surdimensionnés, cadrages extrêmes et sauts d’échelle. Remplissez le cadre et poussez fort la hiérarchie. Gardez le texte courant calme pour que le drame reste lisible.
- **Nostalgique** (-1.5) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.
- **Sombre** (-1.42) : L’essentiel du cadre est dans l’ombre, éclairé par une seule source. Les sombres ne sont jamais d’un noir pur : ils portent un peu de la teinte du fond. Les lumières sont petites et précieuses. Utilisez aussi le fond sombre pour les panneaux, séparés par de petits écarts de clarté. Le sujet est découpé dans l’obscurité par la lumière. L’espace vide est sombre lui aussi, et le texte s’y pose en couleurs claires avec un espacement généreux. La lueur n’est permise que sur l’unique source lumineuse d’une scène.
- **Mûr** (-1) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Métal découpé haïtien

**Technique.** Découpez le sujet dans une seule tôle de baril aplatie, en une silhouette d’un seul tenant : branches, oiseaux, poissons, feuilles et soleils reliés entre eux. Ciselez des jours en dentelle dans chaque forme, martelez certaines zones en léger relief et poinçonnez des rangées de points. Finition rouille ou noire. Accrochez la pièce sur un mur clair, en lumière rasante, pour que les jours projettent une seconde ombre plus nette.

**En appoint.** N’empruntez qu’une silhouette de métal ajouré et son ombre portée sur un mur clair.

**À éviter.** Vèvè et figures d’esprits, chrome neuf brillant, bords parfaits de découpe laser, peinture colorée, fond encombré.

Modèle de prompt d’image (remplacez {subject}) :

`Haitian cut-steel art showing {subject}: a flattened oil-drum sheet hand-cut into a lacy silhouette of trees, birds, fish and suns, hammered relief and punched dot texture, rust-brown or black patina, hung on a pale wall with a soft cast shadow. No text, no logos, no religious symbols, no faces.`

### Style d’appoint : Panneaux sculptés toraja

N’empruntez au style d’appoint que ceci : N’empruntez qu’une bande de spirales imbriquées rouges et noires.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Monochrome.** Choisissez une teinte et tirez-en toutes les couleurs : une teinte pâle pour le fond, un palier moyen pour les panneaux, une ombre profonde pour le texte et un palier saturé pour l’emphase. Les neutres portent une trace de la même teinte. La hiérarchie vient de la clarté, vérifiez donc que chaque palier est bien distinct. À éviter : Des paliers trop proches pour être distingués, une teinte étrangère introduite sans nécessité pour les alertes, des neutres gris plats qui cassent la famille.

**Vif.** Utilisez les couleurs vives en blocs nets et en accents là où il faut de l’énergie : appels à l’action, illustrations, bandeaux de section. Associez-les à beaucoup de fond neutre ou de blanc pour qu’elles restent puissantes. Vérifiez le contraste de chaque association de texte. À éviter : Une couleur vive derrière un long texte courant, plusieurs couleurs vives qui se touchent partout, des dégradés entre teintes vives.

Mode par défaut : sombre. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#FDF6EC` | `oklch(0.976 0.015 77)` | 60% |
| Panneau | `#F2E8DA` | `oklch(0.935 0.022 77)` | 20% |
| Texte | `#23190A` | `oklch(0.222 0.03 76)` | — |
| Texte secondaire | `#72685B` | `oklch(0.523 0.024 74)` | — |
| Accent | `#BF8000` | `oklch(0.648 0.137 74)` | 10% |
| Second accent | `#734C00` | `oklch(0.449 0.095 75)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#19130A` | `oklch(0.191 0.019 77)` | 60% |
| Panneau | `#272017` | `oklch(0.249 0.019 74)` | 20% |
| Texte | `#F1EAE0` | `oklch(0.94 0.015 77)` | — |
| Texte secondaire | `#858079` | `oklch(0.602 0.012 77)` | — |
| Accent | `#C98A1A` | `oklch(0.68 0.137 75)` | 10% |
| Second accent | `#BA9052` | `oklch(0.68 0.095 76)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 16.11 | 15.44 |
| ink / panel | 14.26 | 13.47 |
| ink2 / ground | 5.09 | 4.71 |
| accent / ground | 3.10 | 6.26 |
| accent2 / ground | 7.08 | 6.32 |

**Finition: Métallique.** Simulez le métal avec un dégradé linéaire à plusieurs arrêts et un liseré lumineux d’un pixel, appliqués seulement aux titres, aux filets fins et aux petits éléments décoratifs. Choisissez un métal et gardez-le partout. Un léger reflet lent au survol est la seule animation qu’il lui faut.

### Couleurs d’état

- Succès: `#008320` / `#20B339`
- Avertissement: `#986600` / `#C78600`
- Erreur: `#D42F34` / `#F85452`
- Information: `#0074C8` / `#1999FF`

### Couleurs de graphiques

- Catégorielles: `#8E5E00` `#7FB75B` `#007978` `#65A7F8` `#854D9F` `#ED7E8A`
- Séquentielles: `#F4E5D2` `#DBC3A4` `#C2A276` `#A98148` `#916106` `#6D4700` `#4A2F00`
- Divergentes: `#624000` `#996600` `#C39D69` `#ECE7E1` `#81A7D8` `#3172BF` `#00468B`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Sans humaniste.** Utilisez Alegreya Sans pour les titres et Source Sans 3 pour le texte, avec Source Han Sans pour le chinois. Il se lit naturellement en petit corps et paraît aimable sans être enfantin. Utilisez des graisses moyennes pour les titres et gardez une longueur de ligne confortable. À éviter : Les graisses condensées ou extrêmes, les longs textes en capitales, l’association avec une autre humaniste.

- Titrage: Alegreya Sans
- Texte: Source Sans 3
- Association chinoise: Source Han Sans SC Medium / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Égyptienne peut apparaître dans un rôle secondaire.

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
- Des phrases courtes et retenues. Pas de points d’exclamation, pas d’emoji. Laissez une image ou une phrase parler seule.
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
- `refs/photo-thermal--scene.webp` https://byeskills.com/design/stimuli/img/photo-thermal--scene.webp: Imagerie thermique (scene)
- `refs/haitian-cut-steel--still.webp` https://byeskills.com/design/stimuli/img/haitian-cut-steel--still.webp: Métal découpé haïtien (still)
- `refs/velvet-painting--still.webp` https://byeskills.com/design/stimuli/img/velvet-painting--still.webp: Peinture sur velours noir (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
