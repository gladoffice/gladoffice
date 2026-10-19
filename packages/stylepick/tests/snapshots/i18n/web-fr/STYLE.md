# Style visuel

## Direction

Style typographique international, avec une touche de Bauhaus ; Surimpression trois encres ; Manuscrit ; Deux colonnes (mise en page), Équilibré (densité) ; Pilule ; dans l’ensemble artificiel, retenu.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Artificiel** (+1.5) : Une lumière maîtrisée : studio, lueur d’écran ou néon. Les surfaces sont lisses, enduites ou imprimées, et les couleurs peuvent être synthétiques et saturées. Reflets et brillance sont permis là où les matières les justifient. Grilles, répétition et alignement exact. Les formes sont géométriques et les bords nets ; les motifs se répètent proprement. Utilisez des alignements nets et des espacements constants pour que le caractère fabriqué se voie.
- **Retenu** (-1.25) : Une lumière égale et douce et une gamme de couleurs étroite. Un accent au plus, employé avec parcimonie. Les textures sont discrètes et rarement plus d’une par page. Un espace blanc généreux, peu d’éléments, un alignement soigné. Supprimez tout ce qui n’est que décor. L’animation, s’il y en a, est courte et calme.
- **Mûr** (-1.17) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.
- **Lumineux** (+1) : L’essentiel du cadre est clair : fonds pâles, lumière du jour, ombres douces qui ne deviennent jamais profondes. Les couleurs restent nettes et fraîches plutôt que lourdes. Les ombres tirent vers la teinte du fond plutôt que vers le gris. Beaucoup d’espace autour du sujet. La séparation vient de la couleur et de l’espacement plutôt que de cadres sombres ou de filets épais. Gardez un contraste fort sur le texte même si la page est pâle.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Style typographique international

**Technique.** Organisez tout sur une grille modulaire stricte et alignez chaque élément dessus. Équilibrez la page de façon asymétrique : un grand bloc d’image, une colonne de texte, beaucoup d’espace. Utilisez de la photographie ou des formes géométriques simples recadrées en rectangles nets, souvent en noir et blanc avec une couleur forte, en général le rouge. La typographie est l’élément expressif principal : un sans neutre en hiérarchie claire, aligné à gauche, en drapeau.

**Matière et composition.** Les surfaces sont plates, sans ornement. Le contraste vient de l’échelle : un très grand chiffre ou mot face à un petit texte. N’utilisez filets et séquences numérotées que là où ils organisent l’information. Gardez un généreux espace blanc à gauche ou en haut pour les colonnes de texte. Les images s’alignent sur les lignes de grille et débordent du bord quand cela renforce la composition. Pas plus de deux graisses d’une même famille sans.

**En appoint.** N’empruntez qu’une grille stricte et un bloc ou un filet rouge.

**À éviter.** Les mises en page centrées, l’illustration décorative, plus de deux polices, les ombres portées, les formes rondes et amicales, les dégradés de couleur.

**Notes pour le code.** Ce style tient surtout à la mise en page et à la typographie : une grille CSS de 12 colonnes, une grotesque en deux graisses, un texte aligné à gauche, des sections numérotées seulement quand l’ordre est une information. Les images peuvent être des photos bitmap recadrées en rectangles. Fond blanc, texte noir, un accent rouge.

Modèle de prompt d’image (remplacez {subject}) :

`Swiss International Style composition of {subject}: strict grid, asymmetric balance, black-and-white photography cut into geometric blocks, one red accent block, cool restraint, flat surfaces. No text, no letters, no logos, no people, no faces.`

### Style d’appoint : Bauhaus

N’empruntez au style d’appoint que ceci : N’empruntez qu’une lourde barre noire qui traverse en diagonale un cercle de couleur primaire.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Surimpression trois encres.** Attribuez un rôle à chaque encre et laissez les superpositions créer les couleurs supplémentaires, comme en risographie et en sérigraphie. Les petits défauts de repérage sont bienvenus. Gardez des formes plates et granuleuses, et laissez le papier visible. Le texte se pose dans l’encre la plus foncée ou la surimpression la plus sombre. À éviter : Les dégradés numériques lisses, plus de trois encres, un repérage parfait partout, du texte en encre fluo.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#FAFAF7` | `oklch(0.984 0.004 106)` | 60% |
| Panneau | `#EDEDEA` | `oklch(0.945 0.004 106)` | 20% |
| Texte | `#3657A8` | `oklch(0.476 0.136 265)` | — |
| Texte secondaire | `#5370B2` | `oklch(0.553 0.109 265)` | — |
| Accent | `#FB4BA5` | `oklch(0.686 0.225 353)` | 10% |
| Second accent | `#3657A8` | `oklch(0.476 0.136 265)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#1B1014` | `oklch(0.19 0.02 356)` | 60% |
| Panneau | `#2A1E22` | `oklch(0.251 0.02 357)` | 20% |
| Texte | `#F4E7EC` | `oklch(0.94 0.016 352)` | — |
| Texte secondaire | `#877E81` | `oklch(0.602 0.012 355)` | — |
| Accent | `#FB4BA5` | `oklch(0.686 0.225 353)` | 10% |
| Second accent | `#6F95EC` | `oklch(0.68 0.136 265)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 6.51 | 15.47 |
| ink / panel | 5.80 | 13.38 |
| ink2 / ground | 4.64 | 4.71 |
| accent / ground | 3.02 | 5.88 |
| accent2 / ground | 6.51 | 6.35 |

Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.

`#FFE14D`

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.984 0.980"/>
    <feFuncG type="table" tableValues="0.294 0.980"/>
    <feFuncB type="table" tableValues="0.647 0.969"/>
  </feComponentTransfer>
</filter></svg>
```

### Couleurs d’état

- Succès: `#2D8335` / `#419547`
- Avertissement: `#9D6800` / `#AC7300`
- Erreur: `#BC504B` / `#C95C57`
- Information: `#1F75BF` / `#3284D0`

### Couleurs de graphiques

- Catégorielles: `#AD3171` `#FB794E` `#866200` `#84B82F` `#007B64` `#00B7DB` `#3261C9` `#C384F5`
- Séquentielles: `#F9E0E9` `#E3BBCA` `#CC96AB` `#B4728D` `#9B4E71` `#822955` `#64003B`
- Divergentes: `#83004F` `#B73B79` `#D789AA` `#EEE5E8` `#56B99F` `#00856C` `#005544`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Manuscrit.** Utilisez Caveat pour les titres courts, les notes et les étiquettes, et Source Sans 3 pour tout le texte courant. Pour le chinois, utilisez LXGW WenKai, en gras pour les titres. L’écriture manuscrite doit ressembler à une note en marge : courte, aimable et rare. À éviter : Le manuscrit pour des paragraphes ou des boutons, l’interlettrage des écritures, plus d’une police manuscrite.

- Titrage: Caveat
- Texte: Source Sans 3
- Association chinoise: LXGW WenKai Bold / LXGW WenKai
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Sans géométrique peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.333) :

sm 12 · base 16 · lg 21.3 · xl 28.4 · 2xl 37.9 · 3xl 50.5 · 4xl 67.3

## Mise en page et espacements

**Deux colonnes.** Divisez la vue en deux colonnes, texte d’un côté et image de l’autre, alignés sur une ligne de base ou un haut communs. Le partage peut alterner d’une section à l’autre, mais jamais plus de deux fois de suite. Sur mobile, les colonnes s’empilent avec l’image toujours avant ou toujours après. À éviter : Des partages moitié-moitié sans hiérarchie, trois sections partagées de suite, des images serrées dans une colonne étroite.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 4/10, densité 5/10, énergie 5/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Pilule.** Arrondissez entièrement boutons, champs et étiquettes, et les cartes à environ 20 px. Les ombres sont légères. L’aspect est amical, moderne et accessible, et s’associe bien à une typographie arrondie et à des couleurs vives. Les champs partagent le rayon pilule des boutons pour qu’un formulaire forme une famille, et les anneaux de focus suivent la même forme. À éviter : De grands conteneurs en forme de pilule, des éléments à angles droits à côté des pilules, des bordures épaisses.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Animation

**Calme.** Faites apparaître et disparaître les éléments par l’opacité seule, en environ 200 ms avec une courbe ease-out. Pas de déplacement, de mise à l’échelle ni de rebond. Une animation calme respecte l’attention et convient aux interfaces sérieuses et de lecture. Les changements d’état comme un panneau qui s’ouvre restent en fondu, pour qu’on voie ce qui a changé, mais rien ne traverse l’écran. À éviter : Les glissements, les rebonds, la parallaxe, une animation qui retarde la lecture.

- duration: 200ms
- easing: `ease-out`
- enter: opacity

Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.

## Ton des textes

- Précis et moderne. Des noms précis, des chiffres quand ils sont vrais, pas de chaleur folklorique.
- Sobre et exact. Des phrases affirmatives courtes, pas de superlatifs, pas de points d’exclamation.
- Posé et connaisseur. Des phrases complètes, un vocabulaire précis, pas de langage enfantin ni d’argot.
- Chaleureux, simple et accueillant. Des phrases courtes au rythme facile ; aimable sans points d’exclamation partout.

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
- Garder la saturation sous environ 80 %
- Un seul geste dominant par écran

Jamais, quel que soit le style :

- Les images liées à des rituels religieux autochtones ou à des savoirs restreints : peinture à points et motifs sacrés aborigènes, tā moko maori, peintures de sable et parures sacrées amérindiennes, nierika huichol ; peintures religieuses comme les thangka
- Les icônes religieuses employées comme décor : icônes, bouddhas, divinités, écritures saintes. Dunhuang, Byzance ou l’ornement thaï n’apportent que couleurs, lignes et motifs, jamais de figures sacrées
- Les symboles de haine et militaristes : la croix gammée et ses variantes, les rayons du Soleil levant, le drapeau confédéré, les runes nordiques détournées par des extrémistes
- La propagande politique : emblèmes et slogans de partis. Le constructivisme, le réalisme socialiste et les mosaïques soviétiques n’apportent que composition et couleurs
- Le style personnel d’artistes vivants, les personnages protégés et les marques réelles. Nommer des mouvements, des époques, des régions et des techniques, jamais des personnes

## Images de référence

- `refs/swiss--scene.webp` https://byeskills.com/design/stimuli/img/swiss--scene.webp: Style typographique international (scene)
- `refs/spiral-tie-dye--scene.webp` https://byeskills.com/design/stimuli/img/spiral-tie-dye--scene.webp: Tie-dye en spirale (scene)
- `refs/kamon--still.webp` https://byeskills.com/design/stimuli/img/kamon--still.webp: Kamon (still)
- `refs/prof-public-transport--still.webp` https://byeskills.com/design/stimuli/img/prof-public-transport--still.webp: Transports publics (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
