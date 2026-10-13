# Style visuel

## Direction

Toy bricks, avec une touche de Dessin animé à gros contours ; Surimpression trois encres ; Sans grotesque ; Pleine page (mise en page), Équilibré (densité) ; Papier ; dans l’ensemble lumineux, artificiel.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Lumineux** (+1.58) : L’essentiel du cadre est clair : fonds pâles, lumière du jour, ombres douces qui ne deviennent jamais profondes. Les couleurs restent nettes et fraîches plutôt que lourdes. Les ombres tirent vers la teinte du fond plutôt que vers le gris. Beaucoup d’espace autour du sujet. La séparation vient de la couleur et de l’espacement plutôt que de cadres sombres ou de filets épais. Gardez un contraste fort sur le texte même si la page est pâle.
- **Artificiel** (+1.33) : Une lumière maîtrisée : studio, lueur d’écran ou néon. Les surfaces sont lisses, enduites ou imprimées, et les couleurs peuvent être synthétiques et saturées. Reflets et brillance sont permis là où les matières les justifient. Grilles, répétition et alignement exact. Les formes sont géométriques et les bords nets ; les motifs se répètent proprement. Utilisez des alignements nets et des espacements constants pour que le caractère fabriqué se voie.
- **Enfantin** (+1.33) : Une lumière vive et joyeuse et des couleurs primaires ou bonbon nettes, avec des ombres douces. Les ombres sont douces et courtes, jamais dramatiques. De grandes formes simples, des volumes arrondis, une échelle généreuse. Les objets peuvent avoir un visage ; peu de détails. Les éléments interactifs peuvent vaciller ou rebondir légèrement.
- **Audacieux** (+1) : Contraste élevé, couleurs saturées et formes fortes. La lumière est franche. Choisissez deux ou trois couleurs fortes et employez-les en pleine intensité sur de grandes surfaces. Grande typographie, graisses lourdes, blocs de couleur forts et points focaux clairs. Engagez-vous dans une direction. Laissez un élément surdimensionné ancrer chaque vue et alignez fermement le reste dessus.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Toy bricks

Scene built from plastic toy bricks: studded surfaces, bright primary colors, toy photography.

### Style d’appoint : Dessin animé à gros contours

N’empruntez au style d’appoint que ceci : N’empruntez que le gros contour noir autour d’une ou deux petites illustrations.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Surimpression trois encres.** Attribuez un rôle à chaque encre et laissez les superpositions créer les couleurs supplémentaires, comme en risographie et en sérigraphie. Les petits défauts de repérage sont bienvenus. Gardez des formes plates et granuleuses, et laissez le papier visible. Le texte se pose dans l’encre la plus foncée ou la surimpression la plus sombre. À éviter : Les dégradés numériques lisses, plus de trois encres, un repérage parfait partout, du texte en encre fluo.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#F5F1E8` | `oklch(0.959 0.013 87)` | 60% |
| Panneau | `#E8E4DB` | `oklch(0.92 0.013 87)` | 20% |
| Texte | `#23305E` | `oklch(0.324 0.083 269)` | — |
| Texte secondaire | `#58668E` | `oklch(0.515 0.066 269)` | — |
| Accent | `#009E56` | `oklch(0.613 0.156 154)` | 10% |
| Second accent | `#F0533C` | `oklch(0.653 0.197 31)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#0D1610` | `oklch(0.189 0.018 155)` | 60% |
| Panneau | `#1A251D` | `oklch(0.251 0.022 153)` | 20% |
| Texte | `#E4EEE7` | `oklch(0.94 0.014 156)` | — |
| Texte secondaire | `#7C837E` | `oklch(0.603 0.011 155)` | — |
| Accent | `#30B36A` | `oklch(0.68 0.155 154)` | 10% |
| Second accent | `#FA5C45` | `oklch(0.68 0.197 31)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 11.25 | 15.52 |
| ink / panel | 10.00 | 13.33 |
| ink2 / ground | 5.03 | 4.74 |
| accent / ground | 3.09 | 6.83 |
| accent2 / ground | 3.10 | 5.86 |

Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.

`#23305E`

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.000 0.961"/>
    <feFuncG type="table" tableValues="0.620 0.945"/>
    <feFuncB type="table" tableValues="0.337 0.910"/>
  </feComponentTransfer>
</filter></svg>
```

### Couleurs d’état

- Succès: `#267D2F` / `#419547`
- Avertissement: `#956300` / `#AC7300`
- Erreur: `#B54A46` / `#C95C57`
- Information: `#166FB9` / `#3284D0`

### Couleurs de graphiques

- Catégorielles: `#007E43` `#00BBC1` `#006FAC` `#A292FF` `#9B3F8D` `#F6787E` `#975700` `#ADAB02`
- Séquentielles: `#D9EEDF` `#AFD1B9` `#86B594` `#5B9970` `#2C7E4D` `#006032` `#004120`
- Divergentes: `#00572D` `#008849` `#75B68A` `#E3EAE5` `#C98FBD` `#A54897` `#751869`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Sans grotesque.** Composez les titres en Schibsted Grotesk et le texte en Hanken Grotesk, avec Source Han Sans Heavy pour les titres chinois. De grands titres serrés en graisse forte lui donnent de la présence ; le texte courant reste régulier et confortable. Il convient aux marques éditoriales, culturelles et assurées. À éviter : Un interlettrage très large sur les titres, des graisses fines pour le titrage, des scripts décoratifs à côté.

- Titrage: Schibsted Grotesk
- Texte: Hanken Grotesk
- Association chinoise: Source Han Sans SC Heavy / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Pixel peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.367) :

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Mise en page et espacements

**Pleine page.** Laissez l’image couvrir toute la vue et placez le texte dans les 40 % calmes, en général à gauche. Si la zone derrière le texte est chargée, ajoutez un voile de la couleur du fond entre 35 et 70 % d’opacité. Gardez un texte compact pour que l’image respire. À éviter : Du texte sur la partie la plus chargée d’une image, de lourds voiles sombres qui tuent l’image, plusieurs blocs de texte éparpillés dessus.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 6/10, densité 5/10, énergie 6/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Papier.** Donnez aux cartes un rayon de 4 px, une bordure fine légèrement irrégulière (un filtre de turbulence SVG) et une ombre très légère. Superposez une discrète texture de grain de papier sur les panneaux. Le résultat paraît fait main et tactile sans être brouillon. À éviter : Des textures lourdes qui gênent la lecture, des bordures numériques parfaitement nettes, des reflets brillants.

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

- Chaleureux, simple et accueillant. Des phrases courtes au rythme facile ; aimable sans points d’exclamation partout.
- Précis et moderne. Des noms précis, des chiffres quand ils sont vrais, pas de chaleur folklorique.
- Des mots simples, des phrases courtes, de la chaleur et un peu d’humour. Parlez simplement, sans jamais être condescendant.
- Direct et assuré. Verbes actifs, phrases courtes, pas de précautions oratoires.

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
- Chaque diapositive a une seule tâche : une idée, un graphique ou une image avec un seul propos, pour que le public ne lise et n’écoute jamais deux choses à la fois.
- Les notes de l’orateur portent ce que la diapositive ne dit pas, pour qu’elle reste dépouillée.
- Les graphiques sont tracés à partir des vraies proportions, avec des étiquettes directement sur les données plutôt qu’une légende à décoder.
- Le texte des diapositives fait environ 24 pt ou plus, lisible du fond de la salle.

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

- `refs/soft-3d--scene.webp` https://byeskills.com/design/stimuli/img/soft-3d--scene.webp: 3D douce (scene)
- `refs/xerox-zine--scene.webp` https://byeskills.com/design/stimuli/img/xerox-zine--scene.webp: Fanzine photocopié (scene)
- `refs/bold-cartoon--still.webp` https://byeskills.com/design/stimuli/img/bold-cartoon--still.webp: Dessin animé à gros contours (still)
- `refs/gongbi--still.webp` https://byeskills.com/design/stimuli/img/gongbi--still.webp: Gongbi, pinceau minutieux (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
