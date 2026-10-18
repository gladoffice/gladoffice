# Style visuel

## Direction

Memphis, avec une touche de Sticker bomb ; Complémentaires ; Sans géométrique ; Image d’abord (mise en page), Équilibré (densité) ; Néo-brutal ; dans l’ensemble audacieux, lumineux.

L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.

## Tempérament

- **Audacieux** (+1.58) : Contraste élevé, couleurs saturées et formes fortes. La lumière est franche. Choisissez deux ou trois couleurs fortes et employez-les en pleine intensité sur de grandes surfaces. Grande typographie, graisses lourdes, blocs de couleur forts et points focaux clairs. Engagez-vous dans une direction. Laissez un élément surdimensionné ancrer chaque vue et alignez fermement le reste dessus.
- **Lumineux** (+1.5) : L’essentiel du cadre est clair : fonds pâles, lumière du jour, ombres douces qui ne deviennent jamais profondes. Les couleurs restent nettes et fraîches plutôt que lourdes. Les ombres tirent vers la teinte du fond plutôt que vers le gris. Beaucoup d’espace autour du sujet. La séparation vient de la couleur et de l’espacement plutôt que de cadres sombres ou de filets épais. Gardez un contraste fort sur le texte même si la page est pâle.
- **Artificiel** (+1.42) : Une lumière maîtrisée : studio, lueur d’écran ou néon. Les surfaces sont lisses, enduites ou imprimées, et les couleurs peuvent être synthétiques et saturées. Reflets et brillance sont permis là où les matières les justifient. Grilles, répétition et alignement exact. Les formes sont géométriques et les bords nets ; les motifs se répètent proprement. Utilisez des alignements nets et des espacements constants pour que le caractère fabriqué se voie.
- **Exagéré** (+1.42) : Contraste fort, couleur saturée, lumière dramatique. Les effets sont visibles et assumés. Répétez le geste le plus audacieux une ou deux fois pour qu’il se lise comme un système. Éléments surdimensionnés, cadrages extrêmes et sauts d’échelle. Remplissez le cadre et poussez fort la hiérarchie. Gardez le texte courant calme pour que le drame reste lisible.
- **Déformé** (+1.17) : Lumière et couleur peuvent être expressives plutôt que physiques : un ciel vert, une ombre rouge. La cohérence à l’intérieur de l’image compte plus que l’exactitude. Choisissez un type de déformation et appliquez-le de façon cohérente sur toute la page. Les proportions s’étirent, la perspective bascule, les formes se brisent en plans. Gardez le sujet reconnaissable même plié. Gardez le texte non déformé et lisible même quand les images se tordent.
- **Enfantin** (+1.08) : Une lumière vive et joyeuse et des couleurs primaires ou bonbon nettes, avec des ombres douces. Les ombres sont douces et courtes, jamais dramatiques. De grandes formes simples, des volumes arrondis, une échelle généreuse. Les objets peuvent avoir un visage ; peu de détails. Les éléments interactifs peuvent vaciller ou rebondir légèrement.

## Images et illustration

Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.

### Memphis

**Technique.** Construisez les objets à partir de volumes géométriques affirmés, cylindres, cubes, cônes et demi-cercles, et couvrez-les de motifs bruyants : gribouillis, points confettis, zigzags, terrazzo et grilles noir et blanc. Faites heurter les couleurs exprès, rose et menthe pastel à côté du jaune et du bleu primaires, avec contours et rayures noirs. Les objets ressemblent à du mobilier ou à des jouets ludiques plutôt qu’à des choses réalistes.

**Matière et composition.** Chaque surface reçoit un motif différent, mais limitez-vous à quatre ou cinq motifs et répétez-les. Semez des gribouillis et des triangles libres dans le fond. La composition est vivante et un peu déséquilibrée, mais un objet doit être le centre visuel. Gardez à gauche un panneau pastel uni pour le texte. Cernez les formes de noir pour que le choc reste organisé, et gardez une échelle de motif cohérente d’un objet à l’autre.

**En appoint.** N’empruntez qu’un gribouillis, un motif de confettis ou un panneau terrazzo.

**À éviter.** Les dégradés, le réalisme, les tons terreux assourdis, le minimalisme subtil, une page si chargée que rien n’en est le centre.

**Notes pour le code.** Idéal pour le SVG et les motifs CSS : aplats, traits noirs d’une seule épaisseur, tuiles de motif réutilisables, moins de 60 formes par illustration, contrôlées après rendu. Utilisez une typographie géométrique grasse, des bordures épaisses et des panneaux pastel.

Modèle de prompt d’image (remplacez {subject}) :

`Memphis design illustration of {subject}: squiggles, confetti dots, terrazzo, black-and-white grids, clashing pastels and primaries, playful geometric objects with black outlines, flat colour. No text, no logos, no people, no faces.`

### Style d’appoint : Sticker bomb

N’empruntez au style d’appoint que ceci : N’empruntez que deux ou trois autocollants à bord blanc qui se chevauchent dans un coin.

Ce style peut utiliser des illustrations SVG, mais chaque SVG doit passer ce contrôle :

Affichez chaque illustration SVG après l’avoir générée et regardez-la en taille réelle et à 300 px de large. Si vous ne pouvez pas voir le rendu, ne dessinez que des formes géométriques simples.

- On la reconnaît d’un coup d’œil, y compris à 300 px de large
- Sobriété : au plus une illustration principale et trois petites par écran ; ne pas remplir les vides avec du SVG
- Pas de fouillis : pas d’essaims de petites formes, de points décoratifs épars ni de courbes gratuites ; en général pas plus de 60 tracés et formes par illustration
- Les couleurs viennent uniquement de la palette, cinq au plus
- Traits cohérents : deux épaisseurs au plus par page, extrémités et angles traités de la même façon
- Formes propres : pas de trous, de décalages, de chevauchements accidentels ni de bords coupés
- Elle s’accorde avec le style choisi et le reste de la page ; elle ne ressemble pas à un clipart venu d’ailleurs
- En général moins de 30 Ko par fichier, sans image bitmap intégrée

Corrigez-la une fois puis vérifiez à nouveau. Si elle échoue encore, simplifiez-la, passez à une illustration bitmap ou supprimez-la. Ne laissez jamais un SVG laid.

## Couleur

**Complémentaires.** Laissez dominer la couleur principale et utilisez sa complémentaire avec parcimonie pour le contraste et l’emphase : appels à l’action, mises en valeur, un seul objet. Gardez l’une des deux moins saturée ou d’une autre clarté pour que la paire ne vibre pas douloureusement. Les neutres se placent entre elles. À éviter : Un partage moitié-moitié, les deux couleurs saturées côte à côte sur de grandes surfaces, des paires rouge et vert qui échouent pour les daltoniens sans libellés.

**Assourdi.** Utilisez des couleurs assourdies pour une surface calme et raffinée : bleus poudrés, sauge, argile, pierre. La hiérarchie repose sur les écarts de clarté, gardez donc le texte nettement plus foncé. Un accent un peu plus riche peut réveiller la palette. À éviter : Tout à la même clarté de gris moyen, des couleurs ternes qui paraissent sales, des accents saturés soudains.

Mode par défaut : clair. Livrez les deux jeux.

### Clair

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#F4F9EE` | `oklch(0.975 0.015 127)` | 60% |
| Panneau | `#E6ECDD` | `oklch(0.934 0.021 125)` | 20% |
| Texte | `#171D0D` | `oklch(0.219 0.03 126)` | — |
| Texte secondaire | `#666C5D` | `oklch(0.521 0.024 125)` | — |
| Accent | `#879372` | `oklch(0.644 0.049 124)` | 10% |
| Second accent | `#9586A7` | `oklch(0.645 0.051 306)` | 5% |

### Sombre

| Rôle | Hex | OKLCH | Usage |
| --- | --- | --- | --- |
| Fond | `#12150C` | `oklch(0.189 0.018 123)` | 60% |
| Panneau | `#20231A` | `oklch(0.25 0.017 123)` | 20% |
| Texte | `#E9EDE2` | `oklch(0.94 0.015 123)` | — |
| Texte secondaire | `#7F827A` | `oklch(0.602 0.012 124)` | — |
| Accent | `#929E7D` | `oklch(0.681 0.049 124)` | 10% |
| Second accent | `#A091B2` | `oklch(0.681 0.051 306)` | 5% |

| Paire | Clair | Sombre |
| --- | ---: | ---: |
| ink / ground | 16.12 | 15.53 |
| ink / panel | 14.29 | 13.42 |
| ink2 / ground | 5.08 | 4.72 |
| accent / ground | 3.05 | 6.51 |
| accent2 / ground | 3.14 | 6.31 |

### Couleurs d’état

- Succès: `#457C47` / `#659E67`
- Avertissement: `#956925` / `#B18442`
- Erreur: `#A55A55` / `#C3756F`
- Information: `#3E74A8` / `#5C92C8`

### Couleurs de graphiques

- Catégorielles: `#5E7234` `#5BB7AB` `#366E99` `#B197D3` `#945263` `#CC9968`
- Séquentielles: `#E3ECD6` `#C0CDAA` `#9EB07F` `#7E9354` `#5F7625` `#445900` `#2D3C00`
- Divergentes: `#3E4F0E` `#677A3D` `#9DAB86` `#E6E9E2` `#AC9DC1` `#7D649C` `#523A6F`

Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.

## Typographie

**Sans géométrique.** Composez les titres en Sora et le texte en Figtree, avec Source Han Sans pour le chinois. Utilisez des écarts de taille généreux et des graisses moyennes à grasses pour le titrage, régulière pour le texte. L’approche peut se resserrer légèrement sur les grands titres. Cette voix paraît précise et contemporaine, associez-la à des grilles nettes et à un ornement retenu. À éviter : Les graisses ultra-fines pour le texte courant, des paragraphes en capitales, une seconde police géométrique mélangée.

- Titrage: Sora
- Texte: Figtree
- Association chinoise: Source Han Sans SC Bold / Source Han Sans SC
- Code et données uniquement: JetBrains Mono / Sarasa Mono SC

Une touche de Écriture au pinceau peut apparaître dans un rôle secondaire.

Échelle typographique (base 16 px, rapport 1.367) :

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Mise en page et espacements

**Image d’abord.** Ouvrez avec des images en grands cadres ou une grille de quelques pièces, et rassemblez le texte en un petit groupe bien aligné dans un coin ou sous les images. Les légendes sont courtes. Cette mise en page convient aux portfolios, aux produits très visuels et aux vitrines. À éviter : Un texte minuscule illisible, trop d’images de même taille, un décor qui rivalise avec les images.

**Équilibré.** Utilisez l’échelle d’espacement de base, des listes d’environ cinq éléments et un écart de titre clair mais pas extrême. Groupez serré ce qui va ensemble et séparez largement les groupes. Cette densité convient à la plupart des pages de produit et de contenu. À éviter : Un espacement égal partout, qui aplatit la hiérarchie, ou des basculements soudains vers des sections très serrées.

Réglages : variation 7/10, densité 5/10, énergie 6/10. Utilisez ces valeurs sans les recalculer.

Paliers d’espacement (px) : 4 8 12 16 24 32 48 64

## Composants et matières

**Néo-brutal.** Utilisez des bordures sombres de 3 px, peu ou pas de rayon et une ombre décalée dure de 4 px dans la couleur du texte. Remplissez les blocs de couleur saturée plate. Gardez la direction et la taille du décalage identiques partout pour que cela se lise comme un système. À éviter : Les ombres floues, des décalages incohérents, une douceur pastel qui affaiblit l’impact.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Animation

**Ressort.** Laissez les éléments et les boutons pressés se poser avec un petit dépassement de ressort, de 0,96 à 1 en environ 450 ms. Gardez un dépassement discret. Cela paraît vivant et ludique sans être chaotique. Utilisez le ressort seulement pour les entrées et les appuis ; le survol reste simple. À éviter : Les gros rebonds, le texte qui vacille, des ressorts à chaque survol.

- duration: 450ms
- easing: `cubic-bezier(0.34, 1.56, 0.64, 1)`
- enter: opacity, scale(0.96)

Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.

## Ton des textes

- Direct et assuré. Verbes actifs, phrases courtes, pas de précautions oratoires.
- Chaleureux, simple et accueillant. Des phrases courtes au rythme facile ; aimable sans points d’exclamation partout.
- Précis et moderne. Des noms précis, des chiffres quand ils sont vrais, pas de chaleur folklorique.
- Des phrases audacieuses et percutantes. Des titres courts, de grandes affirmations seulement quand elles sont vraies.
- Des choix de mots ludiques ou étranges, des métaphores inattendues, des phrases au rythme changeant. Gardez un sens clair.
- Des mots simples, des phrases courtes, de la chaleur et un peu d’humour. Parlez simplement, sans jamais être condescendant.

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
- Des dégradés, des aplats ou des tuiles d’icônes à la place d’une image
- Préférer l’asymétrie ; ne centrer que les manifestes, invitations et certificats

Jamais, quel que soit le style :

- Les images liées à des rituels religieux autochtones ou à des savoirs restreints : peinture à points et motifs sacrés aborigènes, tā moko maori, peintures de sable et parures sacrées amérindiennes, nierika huichol ; peintures religieuses comme les thangka
- Les icônes religieuses employées comme décor : icônes, bouddhas, divinités, écritures saintes. Dunhuang, Byzance ou l’ornement thaï n’apportent que couleurs, lignes et motifs, jamais de figures sacrées
- Les symboles de haine et militaristes : la croix gammée et ses variantes, les rayons du Soleil levant, le drapeau confédéré, les runes nordiques détournées par des extrémistes
- La propagande politique : emblèmes et slogans de partis. Le constructivisme, le réalisme socialiste et les mosaïques soviétiques n’apportent que composition et couleurs
- Le style personnel d’artistes vivants, les personnages protégés et les marques réelles. Nommer des mouvements, des époques, des régions et des techniques, jamais des personnes

## Images de référence

- `refs/memphis--scene.webp` https://byeskills.com/design/stimuli/img/memphis--scene.webp: Memphis (scene)
- `refs/shoujo--scene.webp` https://byeskills.com/design/stimuli/img/shoujo--scene.webp: Shōjo manga (scene)
- `refs/kidcore--still.webp` https://byeskills.com/design/stimuli/img/kidcore--still.webp: Kidcore (still)
- `refs/coptic-textile--still.webp` https://byeskills.com/design/stimuli/img/coptic-textile--still.webp: Textile copte (still)

Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).

## Avec les mots de l’utilisateur

Rien d’ajouté.
