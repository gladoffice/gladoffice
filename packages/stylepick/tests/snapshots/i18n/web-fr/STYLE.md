# Style visuel

## Direction

Maisons de tourbe, avec une touche de Lavis d’encre chinois ; Monochrome ; Serif à l’ancienne ; Image d’abord (mise en page), Équilibré (densité) ; Papier ; dans l’ensemble naturel, mûr.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Naturel** (-1.58) : Lumière du jour ou lumière chaude du décor. Les matières sont le bois, le papier, l’argile, le lin, la pierre et les plantes, texture visible. Les couleurs viennent de la terre, des plantes et du temps qu’il fait plutôt que des écrans. Les formes sont irrégulières et asymétriques, comme ce qui pousse. Gardez des bords doux et évitez les grilles parfaites là où elles semblent imposées. Laissez voir textures et légère usure ; la perfection paraît artificielle ici.
- **Mûr** (-1.17) : Une lumière mesurée et une palette sophistiquée : tons profonds, accents assourdis, rien de couleur bonbon. Ombres et textures sont discrètes et soignées. Proportions classiques, rythme régulier et assurance tranquille. Le détail récompense un second regard. Préférez les polices classiques et un espacement régulier à la nouveauté.
- **Nostalgique** (-1) : Une lumière chaude, un peu passée, comme sur de vieilles photos ou des imprimés. Les couleurs vieillissent en douceur. Évitez le blanc numérique pur ; laissez les fonds se réchauffer un peu. Détails d’époque, textures analogiques comme le grain d’impression, le papier et la patine. Proportions classiques. Utilisez typographies et ornements d’époque avec parcimonie, comme un assaisonnement.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Maisons de tourbe

**Technique.** Montrez trois à six petits pignons côte à côte, chacun une façade de bois blanche ou goudronnée, avec une porte et une petite fenêtre. Derrière, toits et murs se fondent en un seul tertre vert, et les murs laissent voir des lits de tourbe et de pierre en arêtes de poisson. Posez l’ensemble bas dans un vaste paysage sans arbres, horizon bas, grand ciel doux. Couleurs sourdes : vert mousse, brun tourbe, pierre grise, encadrements blancs.

**En appoint.** N’empruntez que la rangée de petits pignons blancs sous une ligne de toit verte.

**À éviter.** Les terriers ronds de conte, les verts saturés, les ciels bleus ensoleillés, les murs de rondins.

Modèle de prompt d’image (remplacez {subject}) :

`North Atlantic turf houses showing {subject}: a row of low wooden gables set into thick walls of stacked turf and stone, grass-covered roofs merging with the hillside, white and tarred timber fronts, misty overcast northern light, open moorland. No text, no logos, no people, no faces.`

### Style d’appoint : Lavis d’encre chinois

N’empruntez au style d’appoint que ceci : N’empruntez que deux choses : de généreux espaces vides et un lavis d’encre pâle comme fond ou séparateur.

Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.

## Couleur

**Monochrome.** Choisissez une teinte et tirez-en toutes les couleurs : une teinte pâle pour le fond, un palier moyen pour les panneaux, une ombre profonde pour le texte et un palier saturé pour l’emphase. Les neutres portent une trace de la même teinte. La hiérarchie vient de la clarté, vérifiez donc que chaque palier est bien distinct. À éviter : Des paliers trop proches pour être distingués, une teinte étrangère introduite sans nécessité pour les alertes, des neutres gris plats qui cassent la famille.

**Clair.** Utilisez des couleurs claires et aériennes pour les grandes zones et des versions un peu plus profondes pour les accents et boutons. Gardez le texte foncé pour le contraste. La palette convient aux scènes de jour et aux interfaces amicales ; associez-la à une typographie nette et à des ombres douces. À éviter : Des tons moyens boueux, des accents très foncés qui alourdissent, trop de couleurs à la fois.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#F1F8FF` | `oklch(0.976 0.012 248)` | 60% |
| Panneau | `#DFEBF7` | `oklch(0.935 0.021 248)` | 20% |
| Texte | `#101C28` | `oklch(0.221 0.029 249)` | — |
| Texte secondaire | `#606B77` | `oklch(0.523 0.023 251)` | — |
| Accent | `#5E93CA` | `oklch(0.649 0.1 250)` | 10% |
| Second accent | `#5581AE` | `oklch(0.59 0.085 250)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#0D151C` | `oklch(0.191 0.019 245)` | 60% |
| Panneau | `#1A222B` | `oklch(0.248 0.021 252)` | 20% |
| Texte | `#E4ECF5` | `oklch(0.94 0.015 251)` | — |
| Texte secondaire | `#7C8288` | `oklch(0.604 0.012 248)` | — |
| Accent | `#679DD4` | `oklch(0.681 0.1 250)` | 10% |
| Second accent | `#6F9CCB` | `oklch(0.679 0.085 250)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 16.09 | 15.44 |
| ink / panel | 14.25 | 13.47 |
| ink2 / ground | 5.07 | 4.74 |
| accent / ground | 3.02 | 6.44 |
| accent2 / ground | 3.82 | 6.39 |

### Couleurs d’état

- Succès: `#417C44` / `#74B075`
- Avertissement: `#95681C` / `#C5954F`
- Erreur: `#A95A54` / `#D8847D`
- Information: `#3D75AC` / `#6AA3DD`

### Couleurs de graphiques

- Catégorielles: `#386CA0` `#B893D4` `#994E5B` `#CD995B` `#557433` `#4AB9B3`
- Séquentielles: `#DAEAFC` `#B0CAE7` `#87ABD3` `#5E8DBE` `#346FA9` `#005190` `#003663`
- Divergentes: `#134A7B` `#4175AA` `#89A8CA` `#E3E8EE` `#BD9F7C` `#966626` `#653E00`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Serif à l’ancienne.** Composez les titres en Newsreader et le texte en Literata, avec Source Han Serif pour le chinois. Le texte courant est confortable entre 17 et 19 px avec un interlignage généreux. Utilisez l’italique pour l’emphase et les petites tailles optiques pour les légendes. Il convient aux pages de lecture, à la culture et au patrimoine. À éviter : Le serif ancien comme costume « premium » partout, un interlignage serré, le gras pour le texte courant.

- Titrage: Newsreader
- Texte: Literata
- Association chinoise: Source Han Serif SC SemiBold / Source Han Serif SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Serif très contrasté peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.333) :

sm 12 · base 16 · lg 21.3 · xl 28.4 · 2xl 37.9 · 3xl 50.5 · 4xl 67.3

## Mise en page et espacements

**Image d’abord.** Ouvrez avec des images en grands cadres ou une grille de quelques pièces, et rassemblez le texte en un petit groupe bien aligné dans un coin ou sous les images. Les légendes sont courtes. Cette mise en page convient aux portfolios, aux produits très visuels et aux vitrines. À éviter : Un texte minuscule illisible, trop d’images de même taille, un décor qui rivalise avec les images.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 6/10, densité 5/10, énergie 5/10. Utilisez ces valeurs sans les recalculer.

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

- Des mots concrets et sensoriels : odeur, texture, saison. Évitez le jargon et le vernis technique.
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
- Garder la saturation sous environ 80 %
- Un seul geste dominant par écran

Jamais, quel que soit le style :

- Les images liées à des rituels religieux autochtones ou à des savoirs restreints : peinture à points et motifs sacrés aborigènes, tā moko maori, peintures de sable et parures sacrées amérindiennes, nierika huichol ; peintures religieuses comme les thangka
- Les icônes religieuses employées comme décor : icônes, bouddhas, divinités, écritures saintes. Dunhuang, Byzance ou l’ornement thaï n’apportent que couleurs, lignes et motifs, jamais de figures sacrées
- Les symboles de haine et militaristes : la croix gammée et ses variantes, les rayons du Soleil levant, le drapeau confédéré, les runes nordiques détournées par des extrémistes
- La propagande politique : emblèmes et slogans de partis. Le constructivisme, le réalisme socialiste et les mosaïques soviétiques n’apportent que composition et couleurs
- Le style personnel d’artistes vivants, les personnages protégés et les marques réelles. Nommer des mouvements, des époques, des régions et des techniques, jamais des personnes

## Images de référence

- `refs/lunarpunk--scene.webp` https://byeskills.com/design/stimuli/img/lunarpunk--scene.webp: Lunarpunk (scene)
- `refs/pyrography--scene.webp` https://byeskills.com/design/stimuli/img/pyrography--scene.webp: Pyrogravure (scene)
- `refs/encaustic--still.webp` https://byeskills.com/design/stimuli/img/encaustic--still.webp: Encaustique (still)
- `refs/ukhamba-pottery--still.webp` https://byeskills.com/design/stimuli/img/ukhamba-pottery--still.webp: Poterie ukhamba (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
