# Style visuel

## Direction

Horreur cosmique, avec une touche de Fanzine photocopié ; Surimpression trois encres ; Serif très contrasté ; Éditorial (mise en page), Équilibré (densité) ; Contour encré ; dans l’ensemble exagéré, audacieux.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Exagéré** (+1.67) : Contraste fort, couleur saturée, lumière dramatique. Les effets sont visibles et assumés. Répétez le geste le plus audacieux une ou deux fois pour qu’il se lise comme un système. Éléments surdimensionnés, cadrages extrêmes et sauts d’échelle. Remplissez le cadre et poussez fort la hiérarchie. Gardez le texte courant calme pour que le drame reste lisible.
- **Audacieux** (+1.67) : Contraste élevé, couleurs saturées et formes fortes. La lumière est franche. Choisissez deux ou trois couleurs fortes et employez-les en pleine intensité sur de grandes surfaces. Grande typographie, graisses lourdes, blocs de couleur forts et points focaux clairs. Engagez-vous dans une direction. Laissez un élément surdimensionné ancrer chaque vue et alignez fermement le reste dessus.
- **Sombre** (-1.5) : L’essentiel du cadre est dans l’ombre, éclairé par une seule source. Les sombres ne sont jamais d’un noir pur : ils portent un peu de la teinte du fond. Les lumières sont petites et précieuses. Utilisez aussi le fond sombre pour les panneaux, séparés par de petits écarts de clarté. Le sujet est découpé dans l’obscurité par la lumière. L’espace vide est sombre lui aussi, et le texte s’y pose en couleurs claires avec un espacement généreux. La lueur n’est permise que sur l’unique source lumineuse d’une scène.
- **Grotesque** (+1.42) : Des couleurs maladives ou inattendues, une lumière dure ou sinistre, des ombres profondes. Laissez une couleur paraître un peu fausse, comme un voile de lumière verdâtre sur tout. Des proportions bizarres, des cadrages inconfortables, des choses légèrement de travers. Le malaise sans le gore. Les détails étranges récompensent l’attention sans gêner la lecture ; gardez les panneaux de texte calmes et propres.
- **Déformé** (+1.25) : Lumière et couleur peuvent être expressives plutôt que physiques : un ciel vert, une ombre rouge. La cohérence à l’intérieur de l’image compte plus que l’exactitude. Choisissez un type de déformation et appliquez-le de façon cohérente sur toute la page. Les proportions s’étirent, la perspective bascule, les formes se brisent en plans. Gardez le sujet reconnaissable même plié. Gardez le texte non déformé et lisible même quand les images se tordent.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Horreur cosmique

**Technique.** Faites paraître la scène ordinaire minuscule sous quelque chose de vaste et d’incompréhensible : des formes énormes dans le ciel, une géométrie qui ne tombe pas juste, des formes tentaculaires qui s’élèvent de l’horizon. Les couleurs sont maladives et fausses, ciels verdâtres, violets de bleus, os pâle. La lumière vient d’une source floue. L’horreur est l’échelle et l’étrangeté, jamais le gore.

**Matière et composition.** Gardez le sujet familier petit et détaillé au premier plan pour que l’immensité se lise. Brouillard, pluie ou brume basse cachent les bords des formes impossibles. La composition pèse vers le haut. Laissez à gauche une bande sombre et brumeuse pour le texte. Les surfaces peuvent paraître visqueuses ou très anciennes. Laissez un détail subtilement faux, une ombre dans la mauvaise direction, pour que le malaise grandisse au second regard.

**En appoint.** N’empruntez qu’une brume verte maladive ou une silhouette de tentacule sur un bord.

**À éviter.** Le gore, le sang, les monstres à visage, les tentacules de dessin animé, les couleurs vives et joyeuses, les figures humaines.

**Notes pour le code.** Les images doivent être des bitmaps générés. Utilisez un fond vert presque noir, un texte couleur os pâle et le vert maladif comme unique accent. Une police de titrage condensée ou un serif très contrasté conviennent ; gardez une animation lente ou absente.

Modèle de prompt d’image (remplacez {subject}) :

`Cosmic horror scene of {subject}: vast impossible shapes in a sickly green sky, tendril-like forms on the horizon, overwhelming scale, low haze, unsettling quiet, no gore. No text, no logos, no people, no faces.`

### Style d’appoint : Fanzine photocopié

N’empruntez au style d’appoint que ceci : N’empruntez qu’une bande de toner moucheté ou un bord de papier découpé.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Surimpression trois encres.** Attribuez un rôle à chaque encre et laissez les superpositions créer les couleurs supplémentaires, comme en risographie et en sérigraphie. Les petits défauts de repérage sont bienvenus. Gardez des formes plates et granuleuses, et laissez le papier visible. Le texte se pose dans l’encre la plus foncée ou la surimpression la plus sombre. À éviter : Les dégradés numériques lisses, plus de trois encres, un repérage parfait partout, du texte en encre fluo.

Mode par défaut : sombre. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#E9E9E5` | `oklch(0.933 0.005 107)` | 60% |
| Panneau | `#DCDCD8` | `oklch(0.893 0.005 107)` | 20% |
| Texte | `#7050A0` | `oklch(0.502 0.126 300)` | — |
| Texte secondaire | `#735B9B` | `oklch(0.522 0.101 300)` | — |
| Accent | `#00838A` | `oklch(0.555 0.094 201)` | 10% |
| Second accent | `#DF5D31` | `oklch(0.638 0.173 38)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#081718` | `oklch(0.192 0.021 201)` | 60% |
| Panneau | `#162526` | `oklch(0.251 0.02 201)` | 20% |
| Texte | `#E0EEEF` | `oklch(0.939 0.015 202)` | — |
| Texte secondaire | `#798384` | `oklch(0.602 0.012 204)` | — |
| Accent | `#42AAB1` | `oklch(0.681 0.095 201)` | 10% |
| Second accent | `#EE6B3F` | `oklch(0.68 0.172 39)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 5.16 | 15.40 |
| ink / panel | 4.57 | 13.30 |
| ink2 / ground | 4.66 | 4.71 |
| accent / ground | 3.74 | 6.65 |
| accent2 / ground | 3.00 | 5.94 |

Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.

`#7656A6`

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.000 0.914"/>
    <feFuncG type="table" tableValues="0.514 0.914"/>
    <feFuncB type="table" tableValues="0.541 0.898"/>
  </feComponentTransfer>
</filter></svg>
```

### Couleurs d’état

- Succès: `#1E7629` / `#419547`
- Avertissement: `#8E5E00` / `#AC7300`
- Erreur: `#AE4440` / `#CD5F5A`
- Information: `#0B69B2` / `#3284D0`

### Couleurs de graphiques

- Catégorielles: `#00787E` `#72AADD` `#6A5E9B` `#CB8EBB` `#985151` `#CD9963` `#6B6E25` `#71B78C`
- Séquentielles: `#D2EEF0` `#A2D2D5` `#70B5BA` `#3799A0` `#007B81` `#005B60` `#003E41`
- Divergentes: `#005257` `#008188` `#7AB0B3` `#E1EAEB` `#C69795` `#A15A59` `#722F30`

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

**Éditorial.** Laissez le titre occuper l’essentiel de l’espace, composé très grand, et placez l’image plus petite et légèrement hors grille, chevauchant le titre ou une marge. Utilisez des colonnes asymétriques et un généreux espace blanc. Le texte courant tient dans une colonne étroite au rythme clair. À éviter : Casser la grille partout, des chevauchements qui cachent le texte, des titres trop petits qui perdent la tension éditoriale.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 9/10, densité 5/10, énergie 6/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Contour encré.** Cernez cartes, boutons et champs d’une bordure sombre de 2 à 3 px avec un rayon d’environ 6 px. Pas d’ombres. Le contour donne un aspect imprimé, illustré, et fonctionne avec des aplats de couleur. À éviter : Des bordures grises fines qui paraissent faibles, des composants cernés et non cernés mélangés, l’ajout d’ombres.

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

- Des phrases audacieuses et percutantes. Des titres courts, de grandes affirmations seulement quand elles sont vraies.
- Direct et assuré. Verbes actifs, phrases courtes, pas de précautions oratoires.
- Des phrases courtes et retenues. Pas de points d’exclamation, pas d’emoji. Laissez une image ou une phrase parler seule.
- Un esprit sec et noir, des tournures inattendues. Des détails précis et étranges plutôt que des mots chocs.
- Des choix de mots ludiques ou étranges, des métaphores inattendues, des phrases au rythme changeant. Gardez un sens clair.

## Règles de base

### Obligatoire

- L’univers visuel est déjà choisi par l’utilisateur dans ce document. Ne proposez pas un autre univers visuel et n’en changez pas.
- Avant de commencer, écrivez pour vous une ligne : ce qu’est cette pièce, à qui elle s’adresse, où et sous quelle lumière elle sera utilisée.
- Utilisez telles quelles les valeurs de variation, densité et énergie données dans ce document ; ne les recalculez pas.
- Livrez la pièce complète. Pas d’espaces réservés, pas de « et ainsi de suite », pas de « le reste suit le même modèle ».
- Le texte courant atteint au moins 4,5:1 contre ce qui se trouve réellement derrière lui ; le grand texte (24 px, ou 18,66 px en gras) au moins 3:1.
- Le texte sur les images se pose sur la zone calme de l’image ou sur un voile de la couleur du fond.
- Les niveaux de hiérarchie sont nettement distincts en taille, en graisse ou en couleur, au moins l’un des trois.
- N’espacez jamais les lettres des écritures manuscrites ou scriptes.
- Le chinois, le japonais, le coréen et les autres écritures utilisent une police native adaptée au style ; jamais de carrés de glyphes manquants.
- La longueur de ligne du texte courant reste entre 45 et 75 caractères. Le texte courant à l’écran fait environ 16 px, celui des diapositives environ 24 pt, les petits caractères sur papier au moins 8 pt.
- Floutée, l’image laisse lire dans l’ordre l’élément principal, l’élément secondaire et les groupes.
- L’espacement est serré à l’intérieur des groupes et généreux entre eux, avec plus d’espace au-dessus d’un titre qu’en dessous.
- Les pièces en plusieurs parties (sites, présentations, parcours d’app) utilisent plusieurs familles de mise en page, jamais la même sur des pages consécutives, une partie calme après une partie dense, et une vraie fin : une action, un contact ou une date.
- Les images utilisent le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.
- Un seul langage visuel : même médium, même lumière, même étalonnage. Pour les styles de collage, la même méthode de collage.
- Pas de fausses captures de produit faites de rectangles.
- Pas de texte dessiné dans les images, pas de vraies marques, pas de personnes identifiables, pas d’imitation d’un artiste vivant nommé.
- Un logo repose sur une seule idée et reste lisible à 48 px.
- Quand le style autorise l’illustration SVG, chaque SVG passe le contrôle de qualité décrit dans ce document.
- Utilisez un contenu réel et précis : noms, lieux, dates et prix adaptés au public. Jamais de lorem ipsum, de John Doe, d’Acme ou de Nexus.
- N’employez pas de remplissage marketing comme elevate, seamless, unleash, next-gen, revolutionize, empower, supercharge, cutting-edge, world-class ou game-changer, ni leurs équivalents français.
- N’inventez pas de données précises ni d’arguments commerciaux comme des clients, des prix ou des performances ; les données de démonstration sont signalées comme exemples.
- Relisez chaque texte visible et corrigez ce qui est fautif, vague ou mignon mais faux.
- Construisez toute la pièce d’abord, chaque page, état et image, avant d’en juger quoi que ce soit. Relisez-la ensuite une fois face à ce document, listez chaque problème et corrigez-les en une fois. Regardez encore une fois puis arrêtez : deux passes au plus, car le polissage sans fin use le caractère.
- Posez deux questions à la pièce finie : arrêterait-elle quelqu’un qui fait défiler ? Le vrai sujet y est-il visiblement, plutôt qu’un substitut générique ?
- Demandez-vous si le style choisi est exécuté fidèlement, ou s’il a été discrètement corrigé vers plus institutionnel, plus réaliste ou plus retenu que ce que l’utilisateur a choisi. Si c’est le cas, remettez le style choisi.
- Le premier écran montre ce que c’est, pourquoi cela compte et une action principale, avec le vocabulaire propre à l’univers choisi.
- Chaque élément interactif a des états survol, focus, désactivé, chargement, vide et erreur.
- Les libellés se placent au-dessus des champs. Les boutons disent exactement ce qu’ils font et ne passent jamais à la ligne sur ordinateur.
- La mise en page se replie proprement en une colonne sur mobile.
- Respectez prefers-reduced-motion.

### Par défaut

En cas de conflit avec le style choisi ci-dessus, le style choisi l’emporte.

- Nommez un geste signature, la seule chose qu’on décrira une heure plus tard, et dépensez-y votre audace. Pour les styles denses ou de collage, la signature peut être la plénitude elle-même.
- Entre raffiné et affirmé, choisissez l’affirmé, sauf si le tempérament choisi est retenu ou doux ; alors le raffinement l’emporte.
- Choisissez clair ou sombre selon la vraie scène d’usage ; ce document donne déjà un mode par défaut et les deux jeux.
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
- Un geste dominant par vue ; pour les styles maximalistes ou à autocollants, un centre visuel à la place.
- Préférez l’équilibre asymétrique, sauf si la mise en page choisie est centrée ou si le style repose sur la symétrie.
- N’imbriquez pas de cartes et ne bâtissez pas la structure sur des rangées de cartes identiques icône, titre et texte, sauf si le style choisi le fait exprès.
- Une grille a autant de cellules que de contenus ; les styles suisse ou Bauhaus peuvent utiliser des cellules vides dans la composition.
- Les images sont précises et viennent du monde matériel du sujet, sauf si le style est abstrait ou surréaliste.
- Incluez au moins une image à la composition audacieuse, sauf si le tempérament est retenu ou doux.
- Évitez les cliparts faits de formes simples et les dégradés ou taches à la place des images, sauf si le style choisi repose sur des formes simples ou des champs de couleur.
- Évitez les symboles de logo génériques comme les éclairs, blasons, étincelles ou animaux pris au hasard, sauf si le style appelle des écussons ou des marques ludiques.
- Évitez la cadence aphoristique (« Pas un outil. Un partenaire. ») sauf si le style ou la voix littéraire choisis l’emploient.
- Gardez un seul registre par pièce, avec un titre court et une ligne d’appui courte ; les sections tempérament et littérature de ce document fixent la voix.
- Si possible, demandez à un relecteur neuf, qui n’a pas vu la construction, de nommer les trois points les plus faibles. Corrigez exactement ces trois-là et arrêtez.
- L’animation est un moment orchestré avec une raison (hiérarchie, récit, retour ou changement d’état), qui part d’un état déjà visible ; les styles d’animation ludiques peuvent être plus vivants.
- Habillez les parties qu’on oublie : sélection, anneaux de focus, barres de défilement, soulignements de liens et chiffres tabulaires.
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

- `refs/glitch--scene.webp` https://byeskills.com/design/stimuli/img/glitch--scene.webp: Glitch art (scene)
- `refs/baroque--scene.webp` https://byeskills.com/design/stimuli/img/baroque--scene.webp: Ténébrisme baroque (scene)
- `refs/xerox-zine--still.webp` https://byeskills.com/design/stimuli/img/xerox-zine--still.webp: Fanzine photocopié (still)
- `refs/synthwave--still.webp` https://byeskills.com/design/stimuli/img/synthwave--still.webp: Synthwave (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
