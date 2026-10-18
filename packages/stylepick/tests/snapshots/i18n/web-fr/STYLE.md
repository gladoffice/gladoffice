# Style visuel

## Direction

Brique émaillée mésopotamienne, avec une touche de Peinture murale romaine ; Immersion ; Sans géométrique ; Deux colonnes (mise en page), Équilibré (densité) ; Doux ; dans l’ensemble mûr, nostalgique.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Mûr** (-1.92) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.
- **Nostalgique** (-1.92) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Brique émaillée mésopotamienne

**Technique.** Traitez l’image comme un mur de briques émaillées vu de face, les joints visibles partout. Faites saillir le sujet en bas-relief ; lions ou taureaux avancent de profil en file, émaillés de jaune et de blanc, cernés de bleu-noir. Le fond est un bleu lapis profond, un peu inégal d’une brique à l’autre. Posez une frise de rosettes blanches et jaunes en haut et en bas, et gardez une bande de bleu uni pour le texte.

**En appoint.** N’empruntez qu’une frise de rosettes sur brique émaillée bleu profond.

**À éviter.** Divinités ailées et génies gardiens, cunéiforme ou toute lettre, beige désert comme couleur dominante, carreaux 3D brillants.

Modèle de prompt d’image (remplacez {subject}) :

`Mesopotamian glazed-brick relief of {subject}: forms raised in yellow and white glaze on deep lapis-blue brick, animals striding in profile, rosette frieze bands, visible brick courses, low relief. No text, no cuneiform, no deities, no winged figures, no logos, no human faces.`

### Style d’appoint : Peinture murale romaine

N’empruntez au style d’appoint que ceci : N’empruntez qu’un panneau rouge pompéien profond bordé d’un fin cadre peint.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Immersion.** Peignez toute la page de la couleur principale et construisez chaque autre élément à partir de ses teintes et nuances : panneaux un peu plus clairs ou plus foncés, texte très foncé ou très clair de la même teinte. Une complémentaire peut apparaître à un seul petit endroit comme une étincelle. L’effet est immersif et assuré. À éviter : Des panneaux blancs ou gris qui cassent le champ coloré, un texte à faible contraste dans une teinte moyenne, plusieurs accents concurrents.

**Vif.** Utilisez les couleurs vives en blocs nets et en accents là où il faut de l’énergie : appels à l’action, illustrations, bandeaux de section. Associez-les à beaucoup de fond neutre ou de blanc pour qu’elles restent puissantes. Vérifiez le contraste de chaque association de texte. À éviter : Une couleur vive derrière un long texte courant, plusieurs couleurs vives qui se touchent partout, des dégradés entre teintes vives.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#B09300` | `oklch(0.67 0.138 95)` | 60% |
| Panneau | `#9E8400` | `oklch(0.619 0.127 95)` | 20% |
| Texte | `#19160B` | `oklch(0.2 0.021 95)` | — |
| Texte secondaire | `#2F2C23` | `oklch(0.293 0.016 92)` | — |
| Accent | `#29159F` | `oklch(0.35 0.2 275)` | 10% |
| Second accent | `#382D00` | `oklch(0.301 0.062 94)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#171409` | `oklch(0.191 0.021 95)` | 60% |
| Panneau | `#252217` | `oklch(0.252 0.02 95)` | 20% |
| Texte | `#EEEBE0` | `oklch(0.939 0.015 94)` | — |
| Texte secondaire | `#838179` | `oklch(0.603 0.012 95)` | — |
| Accent | `#7C8CFF` | `oklch(0.681 0.169 275)` | 10% |
| Second accent | `#A4986D` | `oklch(0.679 0.061 94)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 6.05 | 15.43 |
| ink / panel | 4.96 | 13.33 |
| ink2 / ground | 4.66 | 4.72 |
| accent / ground | 4.12 | 6.18 |
| accent2 / ground | 4.55 | 6.39 |

### Couleurs d’état

- Succès: `#003608` / `#20B339`
- Avertissement: `#402800` / `#C78600`
- Erreur: `#65000B` / `#F85452`
- Information: `#002F56` / `#1999FF`

### Couleurs de graphiques

- Catégorielles: `#505AC8` `#E477CE` `#B63613` `#C2A200` `#007E47` `#00B8D6`
- Séquentielles: `#E2E7FD` `#BDC5E9` `#9AA5D4` `#7985C0` `#5A65AB` `#3D4596` `#252380`
- Divergentes: `#3334A0` `#5863D2` `#929FE5` `#E6E7EF` `#B8A455` `#867000` `#564700`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Sans géométrique.** Composez les titres en Sora et le texte en Figtree, avec Source Han Sans pour le chinois. Utilisez des écarts de taille généreux et des graisses moyennes à grasses pour le titrage, régulière pour le texte. L’approche peut se resserrer légèrement sur les grands titres. Cette voix paraît précise et contemporaine, associez-la à des grilles nettes et à un ornement retenu. À éviter : Les graisses ultra-fines pour le texte courant, des paragraphes en capitales, une seconde police géométrique mélangée.

- Titrage: Sora
- Texte: Figtree
- Association chinoise: Source Han Sans SC Bold / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Pixel peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.367) :

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Mise en page et espacements

**Deux colonnes.** Divisez la vue en deux colonnes, texte d’un côté et image de l’autre, alignés sur une ligne de base ou un haut communs. Le partage peut alterner d’une section à l’autre, mais jamais plus de deux fois de suite. Sur mobile, les colonnes s’empilent avec l’image toujours avant ou toujours après. À éviter : Des partages moitié-moitié sans hiérarchie, trois sections partagées de suite, des images serrées dans une colonne étroite.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 4/10, densité 5/10, énergie 6/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Doux.** Utilisez des rayons de 12 à 16 px, sans bordure, et des ombres douces, décalées et floues pour l’élévation. Les surfaces paraissent amicales et tactiles. Gardez une couleur d’ombre teintée vers la teinte du fond et la même ombre pour la même élévation partout. À éviter : Des ombres décalées dures, des rayons mélangés au hasard, des ombres sur tout.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Animation

**Fluide.** Faites entrer les éléments par un court déplacement vers le haut d’environ 12 px et un fondu, en 320 ms avec cubic-bezier(0.22, 1, 0.36, 1). Décalez légèrement les listes, de 40 à 60 ms par élément. Le résultat paraît soigné et posé. À éviter : Les longs décalages, les grandes distances, l’animation de chaque élément au défilement.

- duration: 320ms
- easing: `cubic-bezier(0.22, 1, 0.36, 1)`
- enter: opacity, translateY(12px)

Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.

## Ton des textes

- Posé et connaisseur. Des phrases complètes, un vocabulaire précis, pas de langage enfantin ni d’argot.
- Un ton chaleureux de conteur. Des souvenirs concrets et des mots d’époque, sans parodie.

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
- Le premier écran montre ce que c’est, pourquoi cela compte et une action principale, avec le vocabulaire propre à l’univers choisi.
- Chaque élément interactif a des états survol, focus, désactivé, chargement, vide et erreur.
- Les libellés se placent au-dessus des champs. Les boutons disent exactement ce qu’ils font et ne passent jamais à la ligne sur ordinateur.
- La mise en page se replie proprement en une colonne sur mobile.
- Respectez prefers-reduced-motion.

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
- L’animation est un moment orchestré avec une raison (hiérarchie, récit, retour ou changement d’état), qui part d’un état déjà visible ; les styles d’animation ludiques peuvent être plus vivants.
- Habillez les parties qu’on oublie : sélection, anneaux de focus, barres de défilement, soulignements de liens et chiffres tabulaires.
- Un seul thème par page.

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
- Des ombres portées dures, décalées et sans flou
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
- `refs/lit-i-novel--scene.webp` https://byeskills.com/design/stimuli/img/lit-i-novel--scene.webp: Roman du je (shishōsetsu) (scene)
- `refs/chiaroscuro-woodcut--still.webp` https://byeskills.com/design/stimuli/img/chiaroscuro-woodcut--still.webp: Gravure en camaïeu (still)
- `refs/gekiga--still.webp` https://byeskills.com/design/stimuli/img/gekiga--still.webp: Gekiga (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
