# Style visuel

## Direction

Nabis, avec une touche de Color field ; Deux encres ; Arrondi ; Deux colonnes (mise en page), Équilibré (densité) ; Néo-brutal ; dans l’ensemble déformé.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Déformé** (+1.33) : Lumière et couleur peuvent être expressives plutôt que physiques : un ciel vert, une ombre rouge. La cohérence à l’intérieur de l’image compte plus que l’exactitude. Choisissez un type de déformation et appliquez-le de façon cohérente sur toute la page. Les proportions s’étirent, la perspective bascule, les formes se brisent en plans. Gardez le sujet reconnaissable même plié. Gardez le texte non déformé et lisible même quand les images se tordent.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Nabis

**Technique.** Aplatissez un intérieur intime, pièce sous la lampe, table, fenêtre, en zones de motifs : papier peint rayé, nappe à carreaux, rideau fleuri, chacun posé par petites touches plates. Laissez les motifs se toucher pour que objets et fond se fondent en une seule surface décorative. Tons précieux éteints, prune, olive, ocre, vieux rose, bleu ardoise, mats comme une détrempe sur carton. Cadrez serré, relevez le sol, réduisez les ombres à des aplats plus sombres.

**En appoint.** N’empruntez qu’un patchwork serré de motifs éteints côte à côte.

**À éviter.** Perspective profonde, modelé, couleurs saturées, visages détaillés, grands murs nus.

Modèle de prompt d’image (remplacez {subject}) :

`Nabis-style painting of {subject}: intimate lamp-lit interior flattened into side-by-side decorative patterns, striped wallpaper, checked cloth and floral curtain merging into one surface, muted plum, olive, ochre, dusty rose and slate blue, matte distemper on cardboard, tilted floor. No text, no logos, no faces.`

### Style d’appoint : Color field

N’empruntez au style d’appoint que ceci : N’empruntez qu’un champ de couleur aux bords doux derrière le contenu.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Deux encres.** Donnez à l’encre principale 70 à 85 % de la surface imprimée, illustrations et titres, et gardez la seconde pour les dates, étiquettes ou un objet choisi. Là où elles se superposent, multipliez-les en une couleur plus sombre ; cette surimpression n’est pas une nouvelle encre. Gardez le papier visible sur toute la page. À éviter : Employer les deux encres à égalité, une troisième couleur qui apparaît, le texte courant dans une encre claire.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#E9E9E5` | `oklch(0.933 0.005 107)` | 60% |
| Panneau | `#DCDCD8` | `oklch(0.893 0.005 107)` | 20% |
| Texte | `#302D2E` | `oklch(0.301 0.005 355)` | — |
| Texte secondaire | `#626060` | `oklch(0.491 0.003 17)` | — |
| Accent | `#399463` | `oklch(0.599 0.115 157)` | 10% |
| Second accent | `#302D2E` | `oklch(0.301 0.005 355)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#0C1710` | `oklch(0.191 0.021 156)` | 60% |
| Panneau | `#1A251E` | `oklch(0.251 0.02 157)` | 20% |
| Texte | `#E4EEE7` | `oklch(0.94 0.014 156)` | — |
| Texte secondaire | `#7C837E` | `oklch(0.603 0.011 155)` | — |
| Accent | `#54AD7B` | `oklch(0.679 0.114 157)` | 10% |
| Second accent | `#9B9798` | `oklch(0.68 0.005 0)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 11.20 | 15.43 |
| ink / panel | 9.91 | 13.32 |
| ink2 / ground | 5.13 | 4.72 |
| accent / ground | 3.09 | 6.67 |
| accent2 / ground | 11.20 | 6.35 |

Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.224 0.914"/>
    <feFuncG type="table" tableValues="0.580 0.914"/>
    <feFuncB type="table" tableValues="0.388 0.898"/>
  </feComponentTransfer>
</filter></svg>
```

### Couleurs d’état

- Succès: `#1E7629` / `#419547`
- Avertissement: `#8E5E00` / `#AC7300`
- Erreur: `#AE4440` / `#CD5F5A`
- Information: `#0B69B2` / `#3284D0`

### Couleurs de graphiques

- Catégorielles: `#1A7C4D` `#35B6D3` `#5861AA` `#D288BF` `#A04E37` `#B9A448`
- Séquentielles: `#D9EEE0` `#AED2BA` `#83B596` `#589A73` `#267E51` `#006037` `#004124`
- Divergentes: `#005631` `#278555` `#81B293` `#E3EAE5` `#C194B5` `#9B558A` `#6C2B5E`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Arrondi.** Utilisez Fredoka pour les titres et Nunito pour le texte, avec ZCOOL KuaiLe pour les titres chinois ludiques et Source Han Sans pour le texte. Les polices arrondies s’associent naturellement aux boutons pilule, aux angles doux et aux couleurs vives. Gardez des graisses moyennes à grasses pour les titres. À éviter : L’arrondi dans des contextes juridiques ou financiers sérieux, les graisses très fines, le mélange avec des titrages géométriques tranchants.

- Titrage: Fredoka
- Texte: Nunito
- Association chinoise: ZCOOL KuaiLe / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Serif à l’ancienne peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.3) :

sm 12.3 · base 16 · lg 20.8 · xl 27 · 2xl 35.2 · 3xl 45.7 · 4xl 59.4

## Mise en page et espacements

**Deux colonnes.** Divisez la vue en deux colonnes, texte d’un côté et image de l’autre, alignés sur une ligne de base ou un haut communs. Le partage peut alterner d’une section à l’autre, mais jamais plus de deux fois de suite. Sur mobile, les colonnes s’empilent avec l’image toujours avant ou toujours après. À éviter : Des partages moitié-moitié sans hiérarchie, trois sections partagées de suite, des images serrées dans une colonne étroite.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 5/10, densité 5/10, énergie 4/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Néo-brutal.** Utilisez des bordures sombres de 3 px, peu ou pas de rayon et une ombre décalée dure de 4 px dans la couleur du texte. Remplissez les blocs de couleur saturée plate. Gardez la direction et la taille du décalage identiques partout pour que cela se lise comme un système. À éviter : Les ombres floues, des décalages incohérents, une douceur pastel qui affaiblit l’impact.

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

- Des choix de mots ludiques ou étranges, des métaphores inattendues, des phrases au rythme changeant. Gardez un sens clair.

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

- `refs/child-drawing-mono--scene.webp` https://byeskills.com/design/stimuli/img/child-drawing-mono--scene.webp: Dessin d’enfant au crayon (scene)
- `refs/point-cloud--scene.webp` https://byeskills.com/design/stimuli/img/point-cloud--scene.webp: Nuage de points (scene)
- `refs/color-field--still.webp` https://byeskills.com/design/stimuli/img/color-field--still.webp: Color field (still)
- `refs/photo-tiltshift--still.webp` https://byeskills.com/design/stimuli/img/photo-tiltshift--still.webp: Photo à bascule, effet maquette (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
