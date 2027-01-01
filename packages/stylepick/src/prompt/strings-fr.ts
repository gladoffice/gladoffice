// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in French (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_FR: Record<PageKind, string> = {
  deck: 'présentation',
  poster: 'affiche',
  site: 'site web',
  doc: 'document',
  social: 'publication sur les réseaux sociaux',
  card: 'carte',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs.at(-1)}`

export const PROMPT_FR: PromptStrings = {
  punct: { colon: '\u202f: ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Parti pris visuel',
  palette: 'Palette',
  type: 'Typographie',
  detail: 'Lignes, formes et images',
  composition: 'Composition',
  pictures: 'Images',
  avoid: 'À éviter',
  accentOnly: 'Par petites touches',
  picture: {
    lead: 'Style {name}',
    palette: 'Palette',
    roles: {
      ground: 'fond',
      text: 'traits au premier plan',
      primary: 'couleur principale',
      accent: 'accent',
      accent2: 'petites touches de couleur',
    },
    aspect: 'Format\u202f: 3:2 (modifiable selon les besoins)',
    avoid: 'À éviter',
    exclusions: {
      text: 'texte ou lettres',
      logos: 'logos',
      watermarks: 'filigranes',
      brands: 'marques réelles',
      people: 'personnes réelles',
    },
  },
  forKind: (name, kind) =>
    `Créez un modèle ${kind === 'poster' ? 'd’' : 'de '}${KIND_FR[kind]} dans le style ${name}.`,
  forUser: (name) => `Concevez le visuel dans le style ${name}.`,
  forAi: (name) => `Style\u00a0: ${name}. Réalisez le design dans ce style.`,
  reference:
    'Prenez ces indications comme une référence, pas comme un règlement : gardez-en l’esprit et adaptez les détails au contenu.',
  roles: {
    ground: 'fond de page',
    surface: 'panneaux et cartes',
    text: 'texte',
    muted: 'texte secondaire',
    primary: 'couleur principale : titres, formes majeures et boutons',
    accent: 'deuxième couleur, sur de plus petites surfaces',
    accent2: 'troisième couleur, par touches infimes',
    line: 'filets et bordures',
  },
  lightSet: 'Pages claires',
  darkSet: 'Pages sombres',
  voiceLabel: 'Ton des textes',
  cjk: 'Pour les textes en chinois, japonais et coréen',
  heading: 'Titres',
  body: 'Texte courant',
  accentFace: 'Citations et mises en valeur',
  lines: 'Lignes',
  shapes: 'Formes et cadres d’image',
  photos: 'Traitement des photos',
  icons: 'Icônes',
  density: 'Densité',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filet double',
          thickThin: 'filet épais puis fin',
          thinThick: 'filet fin puis épais',
          tri: 'filet triple',
        }[l.compound],
      l.dash &&
        { dashed: 'en tirets', dotted: 'en pointillés', 'dash-dot': 'tirets et points alternés' }[
          l.dash
        ],
      `filets de ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'images découpées selon cette forme'
        : s.corners === 0
          ? 'angles droits'
          : `coins arrondis avec un rayon de ${Math.round(s.corners * 100)}\u00a0% du petit côté`,
      s.shadow && 'ombre douce',
      s.glow && 'lueur',
      s.outlined && 'cartes avec contour',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Mises en page à alterner :',
  plan: {
    deck: (l) =>
      `Organisez les diapositives\u00a0: utilisez ${l[0]} pour la couverture, ${l[1] ?? l[0]} pour les ouvertures de section, puis alternez ${list(l)} pour les diapositives de contenu. Ne reprenez jamais la même mise en page sur deux diapositives consécutives\u00a0; donnez à chacune un point focal clair.`,
    poster: (l) =>
      `Choisissez une mise en page, ${l[0]}${l[1] ? ` ou ${l[1]}` : ''}, et tenez-vous à ce choix\u00a0: un élément dominant, tous les autres nettement plus petits.`,
    site: (l) =>
      `${l[0]} pour la section d’ouverture\u00a0; dans les sections suivantes, alternez ${list(l.slice(1).length ? l.slice(1) : l)} sur une grille commune.`,
    doc: (l) =>
      `${l[0]} pour la couverture\u00a0; ${l[1] ?? l[0]} pour les pages intérieures et ${l[2] ?? l[0]} pour les pages spéciales.`,
    social: (l) =>
      `Une seule mise en page par publication, ${l[0]}\u00a0; sur une série, alternez ${list(l)}.`,
    card: (l) =>
      `${l[0]} pour le recto\u00a0; ${l[1] ?? l[0]} pour le verso, avec un traitement plus sobre.`,
  },
  examples: {
    colon: '\u202f: ',
    title: 'Exemples à étudier',
    intro:
      'Si vous pouvez ouvrir des liens web, étudiez d’abord ces exemples : ils montrent ce style en situation. Reprenez leur traitement visuel (couleurs, typographie, lignes, texture, composition) ; ne copiez jamais leur contenu, leurs textes ou leurs images. Sans accès au web, ignorez-les.',
    page: 'Une page web en ligne dans ce style',
    picture: 'Une image dans ce style',
    preview: 'Un visuel dans ce style',
  },
  fonts: {
    colon: '\u202f: ',
    title: 'Polices',
    roles: {
      heading: 'Titres',
      body: 'Texte courant',
      accent: 'Citations et mises en valeur',
      'zh-heading': 'Titres en chinois',
      'zh-body': 'Texte courant en chinois',
      'ja-heading': 'Titres en japonais',
      'ja-body': 'Texte courant en japonais',
      'ko-heading': 'Titres en coréen',
      'ko-body': 'Texte courant en coréen',
    },
    gladoffice:
      'Chargez chaque police depuis le site de polices de GladOffice : placez sa ligne dans le <head> de la page, puis définissez sa propriété font-family en CSS.',
    google:
      'Chargez les polices depuis Google Fonts : placez cette ligne dans le <head> de la page, puis définissez la propriété font-family de chacune en CSS.',
    googleMissing:
      'Ces polices ne sont pas sur Google Fonts : chargez-les depuis le site de polices de GladOffice, avec une ligne par police dans le <head> :',
    download: 'Hébergez les fichiers de polices avec la page. Pour chaque police ci-dessous :',
    steps: [
      '1. Téléchargez chacun de ses zips et décompressez-les tous dans son dossier à côté de la page ; conservez-y le fichier de licence (chaque zip contient le même fichier de licence).',
      '2. Placez ses lignes dans le <head> de la page.',
      '3. Définissez sa propriété font-family en CSS.',
    ],
    zip: 'Zip',
    folder: 'Dossier',
    fallback:
      'Si une police ne se charge pas, utilisez la famille générique la plus proche (serif, sans-serif, monospace ou cursive, selon le cas), jamais une autre police désignée par son nom.',
  },
  designmd: {
    title: '{name} — système de design',
    intro:
      'Voici le système de design de ce projet. Chaque écran, chaque page et chaque document du projet suit ce fichier : n’utilisez que ces jetons et ces règles, et n’inventez jamais de nouvelles couleurs, polices, tailles ou effets.',
    colours: 'Jetons de couleur',
    lightScheme: 'Thème clair',
    darkScheme: 'Thème sombre',
    oneScheme: 'Ce style n’a qu’un seul thème : conservez ces couleurs aussi en mode sombre.',
    tokens: {
      bg: 'fond de page',
      surface: 'panneaux, cartes et champs de saisie',
      text: 'texte courant et titres',
      'text-muted': 'texte secondaire',
      primary:
        'couleur principale : boutons principaux, formes majeures, liens là où le contraste suffit',
      secondary: 'deuxième couleur, sur de plus petites surfaces',
      accent: 'troisième couleur, par touches infimes',
      border: 'filets et bordures',
      'on-primary': 'texte et icônes sur la couleur principale',
    },
    css: 'Utilisez-les toujours comme propriétés personnalisées CSS, jamais comme valeurs brutes dans les composants :',
    pass: 'Paires de texte conformes à AA (4.5:1) ; n’utilisez le texte que dans ces paires :',
    pair: '{fg} sur {bg} : {ratio}:1',
    typography: 'Typographie',
    families: 'Utilisez ces familles pour tous les textes :',
    scale:
      'Échelle typographique : rapport {ratio} sur un corps de texte de 16 px. N’utilisez que ces tailles :',
    scaleHead: '| Niveau | px | rem | Jeton |',
    levels: {
      display: 'Affichage',
      h1: 'Titre 1',
      h2: 'Titre 2',
      h3: 'Titre 3',
      h4: 'Titre 4',
      body: 'Texte courant',
      small: 'Petit texte',
      caption: 'Légende',
    },
    weights: 'Graisses : titres {heading}, texte courant {body}, mise en valeur {bold}.',
    accentWeight: 'Citations et mises en valeur : graisse {accent}.',
    leading:
      'Interlignes : titres {heading}, texte courant {body}, texte courant en chinois, japonais et coréen {cjk}.',
    space: 'Espacement, forme et profondeur',
    spacing:
      'Échelle d’espacement ; le pas de base est de {base} px. Chaque marge extérieure, chaque écart et chaque marge intérieure correspond à l’un de ces pas :',
    corners: 'Coins : petit {sm}, moyen {md}, grand {lg}, arrondi complet {full}.',
    pillCorners:
      'Les boutons, les champs et les pastilles sont entièrement arrondis ; les cartes et les boîtes de dialogue utilisent le grand coin.',
    border: 'Bordure : {border}.',
    noBorder: 'Bordure : aucune ; séparez les zones par la couleur de surface et l’espace.',
    shadows:
      'Ombres : {one} pour les éléments en relief, {two} pour les boîtes de dialogue et les menus.',
    noShadow: 'Ombres : aucune ; la profondeur vient uniquement de la couleur et des bordures.',
    rules: 'Filets : {name} ({detail}).',
    surface: 'Surfaces : aplats.',
    glass:
      'Surfaces : panneaux translucides sur un arrière-plan flouté (`backdrop-filter: blur(16px)`), avec la bordure en guise de reflet.',
    texture: 'Texture : {texture}, uniquement sur le fond de page, jamais sous un petit texte.',
    components: 'Composants',
    componentsIntro:
      'Construisez chaque contrôle à partir des jetons ci-dessus. Chaque contrôle a ces états :',
    states: {
      hover: 'Survol : {hover}.',
      active: 'Actif (appuyé) : {active}.',
      focus: 'Focus-visible : {focus} ; ne le supprimez jamais.',
      disabled: 'Désactivé : {disabled} ; aucun survol.',
      selected: 'Sélectionné : {selected}.',
    },
    parts: {
      primary: 'Bouton principal',
      secondary: 'Bouton secondaire',
      ghost: 'Bouton fantôme',
      input: 'Champs et listes de sélection',
      card: 'Cartes',
      nav: 'Barre de navigation',
      chip: 'Étiquettes et pastilles',
      link: 'Liens',
      table: 'Tableaux',
      dialog: 'Boîtes de dialogue',
      icons: 'Icônes',
    },
    layout: 'Mise en page et responsive',
    patterns: 'Utilisez ces modèles de page et alternez-les d’une page à l’autre :',
    grid: 'Grille : 12 colonnes avec une gouttière de {gutter} px ; contenu large de {max} px au maximum, centré.',
    breakpoints: 'Points de rupture :',
    steps: {
      small:
        'En dessous de 640 px : une seule colonne ; chaque titre descend d’un niveau ; marges latérales de {margin} px.',
      medium:
        'De 640 à 1023 px : jusqu’à 6 colonnes ; la navigation se replie en un bouton de menu.',
      large: 'De 1024 à 1279 px : 12 colonnes et barre de navigation complète.',
      wide: '1280 px et plus : le contenu reste à {max} px ; seul l’espace autour grandit.',
    },
    pictures: 'Images',
    photos: 'Traitement des photos : {photos}.',
    frames: 'Cadres : {name} ({detail}).',
    pattern:
      'Consigne d’image pour un modèle d’images ; remplacez {subject} par ce que l’image montre :',
    materials: 'Autres supports',
    slides:
      'Diapositives : 1920 × 1080 px ; titres de {title} px (Titre 1 × 2) ; texte courant d’au moins 24 px ; une idée par diapositive ; alternez les modèles de page ci-dessus.',
    documents:
      'Documents : texte courant de {body} pt ; titres de {h4}, {h3}, {h2} et {h1} pt ; mêmes couleurs et mêmes familles.',
    posters:
      'Affiches : fixez d’abord la taille d’affichage ({display} px sur 1080 px de large) ; tout le reste est nettement plus petit.',
    never: 'À ne jamais faire',
    tokensOnly:
      'N’utilisez jamais de couleur, de police, de taille, de coin ni d’ombre qui ne soit pas un jeton ci-dessus.',
    failing: 'Ne mettez jamais de texte {fg} sur {bg} : {ratio}:1 ne respecte pas AA.',
  },
  forUserKind: (name, kind) =>
    `Concevez ${kind === 'site' || kind === 'doc' ? 'un' : 'une'} ${KIND_FR[kind]} dans le style ${name}.`,
  subject:
    'Rédigez chaque consigne d’image selon ce modèle, en remplaçant `{subject}` par une phrase simple qui nomme tous les éléments devant apparaître, par exemple : "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." Les images ne doivent contenir ni texte, ni logos, ni visages.',
  video: {
    intro: 'Réalisez une vidéo dans le style {name}.',
    motion: 'Mouvement',
    rules: 'Vidéo',
    personalities: {
      calm: 'Calme : sans hâte et tout en douceur ; rien ne rebondit. Courbe d’accélération : ease-out.',
      smooth:
        'Fluide : les éléments glissent d’environ 12 px jusqu’à leur place et s’y posent sans dépassement. Courbe d’accélération : cubic-bezier(0.22, 1, 0.36, 1), un ease-out marqué.',
      spring:
        'Élastique : les éléments grandissent à partir de 96 % avec un léger dépassement, puis se stabilisent. Courbe d’accélération : un ressort.',
      'stop-motion':
        'Stop motion : chaque mouvement en 4 étapes visibles, comme filmé image par image ; chaque élément se pose avec une inclinaison aléatoire pouvant aller jusqu’à 1°.',
      showcase:
        'Spectacle : un geste signature porte toute l’énergie ; tout le reste demeure discret. Courbe d’accélération : cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Titres et chiffres',
      text: 'Texte et boutons',
      picture: 'Images',
      other: 'Icônes, graphiques et formes',
    },
    entrance: '{part} arrivent : {effect}, {ms} ms ({frames} photogrammes)',
    stagger:
      'Décalage de {ms} ms ({frames} photogrammes), en s’éloignant de ce qui a déclenché le mouvement ; chaque élément démarre quand le précédent en est au tiers.',
    exit: 'Sorties de {min}–{max} ms, de 40 à 50 % plus courtes que l’arrivée et en accélérant, ou emportées par la caméra ; jamais un fondu après une pause.',
    emphasis:
      'Mise en valeur : {effect}, une seule fois, sur le chiffre clé ou l’appel à l’action.',
    noEmphasis: 'Mise en valeur par la taille et la couleur, pas par le mouvement.',
    transition:
      'Transition signature, tirée du support propre au style (le papier qui se plie ou se déchire, l’encre qui bave, une photo qui s’ouvre à travers un objet qu’elle contient) : {effect}, {ms} ms ({frames} photogrammes), à la coupe qui compte le plus.',
    effects: {
      fade: 'en fondu',
      'fly-up': 'montée en place depuis le bas',
      'fly-left': 'glissement depuis la gauche',
      zoom: 'agrandissement depuis un peu plus petit',
      wipe: 'balayage',
      typewriter: 'écriture lettre par lettre',
      pulse: 'une pulsation',
      grow: 'léger grossissement puis stabilisation',
      teeter: 'un petit balancement d’un côté à l’autre',
      spin: 'un tour complet',
    },
    transitions: {
      fade: 'la couleur de fond jaillit d’un objet à l’écran puis se retire, laissant place au plan suivant',
      dissolve: 'un raccord sur une forme ou une couleur que les deux plans partagent',
      push: 'le plan suivant repousse l’ancien dans la direction où les choses bougent déjà',
      wipe: 'un balayage par une forme du monde représenté (un bord de page, un trait, un objet qui traverse le cadre)',
      zoom: 'la caméra traverse un objet (une fenêtre, une lettre, un point) pour entrer dans le plan suivant',
      cover:
        'le plan suivant glisse par-dessus l’ancien dans le sillage d’un objet qui traverse le cadre',
      uncover: 'l’ancien plan s’écarte comme une page ou une carte et révèle le suivant',
      split: 'le cadre s’ouvre en deux le long d’une ligne de l’image',
      morph: 'les éléments communs rejoignent leur nouvelle place',
      circle: 'un iris qui s’ouvre depuis un objet à l’écran (un soleil, un point, un objectif)',
    },
    frame:
      'Format : 16:9 (1920 × 1080) ou 9:16 (1080 × 1920), 30 fps. Gardez le texte et les visages dans la zone de sécurité, à 5 % de chaque bord ; en 9:16, laissez aussi libres les 15 % du haut et les 20 % du bas, où les applications placent leurs boutons.',
    shots:
      'Des plans de {min}–{max} s ; chaque plan dit ce que fait le sujet (un verbe d’action : « apparaît » n’en est pas un). Variez les mises en page ci-dessus d’un plan à l’autre.',
    subject:
      'Filmez un sujet, pas une page : {subject}. Le sujet agit dans chaque plan (se déplace, tourne, bascule, se pose) et guide l’œil d’une coupe à l’autre ; dans la moitié des plans au moins, quelque chose tourne.',
    subjects: {
      photo:
        'un détourage d’une seule chose réelle tirée des photos (un bateau, une tasse, un vélo)',
      painting: 'un seul objet peint (un bateau, un fruit, un oiseau)',
      drawing: 'un seul objet dessiné au trait, qui se trace de lui-même',
      print:
        'un seul motif imprimé, gravé comme un bloc d’impression ou un tampon (un oiseau, une clé, un soleil)',
      craft:
        'un seul objet en papier ou artisanal (un oiseau en papier découpé, un bateau plié, un cœur cousu)',
      digital: 'un seul objet vectoriel plat ou pictogramme',
      'art-movement': 'un seul objet dessiné dans les formes propres au mouvement',
      'east-asian': 'un seul objet tracé au pinceau (un poisson, une branche, la lune)',
      'world-folk': 'un seul motif folklorique (un oiseau, une fleur, un personnage)',
      design:
        'un seul objet géométrique qui se comporte comme une chose réelle (un disque et une anse : une poêle soulevée, inclinée puis reposée)',
      animation: 'un seul personnage ou accessoire dessiné dans le style',
      genre: 'un seul objet emblématique du genre',
      literature: 'un seul objet du monde de l’histoire (un livre, une lampe, une lettre)',
      profession: 'un seul outil ou produit du métier',
      'world-contemporary': 'un seul objet des rues et des écrans de cette culture',
    },
    craft: {
      photo:
        'Laissez l’objectif créer le mouvement : travelling avant lent, passage devant un premier plan flou, bascule de point du proche au lointain. Une photo qui ne fait que grossir ressemble à une diapo : détachez le sujet du fond et bougez-les à des vitesses différentes. Son : le lieu (vent, rue, pièce), des mains sur les objets, au plus un déclic.',
      print:
        'Montez l’image comme une presse : un aplat d’encre à la fois, un rien hors repérage, puis pressé ; les feuilles se lèvent, se retournent et s’empilent sous une caméra bien à plat. Ombres douces et halos changent l’encre en lumière : supprimez-les et faites arriver chaque couleur d’un bloc. Son : rouleau, coup de presse, papier qui glisse et se déchire.',
      'east-asian':
        'Faites jouer le vide : la caméra le parcourt comme une main déroule un rouleau, et la brume, l’eau ou le fond nu relient deux lieux. Un ornement de bord à bord ne laisse rien à regarder : un seul élément bouge dans le vide et se pose avant la coupe. Son : une corde pincée ou un coup sur du bois entouré de silence, l’eau, le papier.',
      painting:
        'Que la peinture fasse le changement : une touche pose une forme, un lavis s’étale, une couleur se glisse sous sa voisine ; la caméra approche la surface, trame, relief ou brillant. Une texture qui rampe sur une forme mobile ressemble à un filtre : fixez le grain au support et les touches à leur objet. Son : poils de pinceau, eau, chiffon sur la surface.',
      drawing:
        'Les marques arrivent comme la main les fait (ligne, point, frottage, tache), la forme principale avant les détails, la caméra près de l’endroit touché. Un dessin tracé partout à la fois semble mécanique : qu’un endroit mène. Le trait d’un être vivant peut trembler d’un dessin à l’autre ; la feuille reste fixe. Son : l’outil sur son support.',
      craft:
        'Bougez les pièces comme des doigts : glisser, plier, pivoter, poser, avec un bref arrêt au lâcher ; caméra basse et proche. Une pièce qui glisse sans poids semble collée : gardez une lampe fixe, devant ou derrière, qui réagit à chaque geste, et laissez le papier se froisser, le fil se tendre, l’argile s’enfoncer. Son : la matière touchée, pliée, tapotée.',
      digital:
        'Bougez selon la règle qui construit l’image : les pixels sautent de case en case, les caractères changent sur place, les contours plient par leurs points, les volumes tournent sous une lumière fixe. Tournés ou redimensionnés en douceur, pixels et caractères cassent la grille : redessinez à chaque pas, panotez par cases entières. Son : notes brèves, clics, bourdonnement.',
      'art-movement':
        'Mettez en mouvement l’idée même du courant : des plans se croisent, des points forment une figure, un corps modelé tourne sous une lumière rasante. Un tableau connu sous un zoom lent est une diapo de musée : créez une scène neuve avec ses formes et faites-les agir tour à tour. Son : l’outil sur son support, un instrument ou un bruit de l’époque.',
      'world-folk':
        'Faites naître le motif sous nos yeux : il grandit dans l’ordre où on le tisse, brode, sculpte ou peint, la caméra suit une bordure puis recule sur l’ensemble. Déformé ou mêlé à celui d’une autre région, un motif perd son sens : déplacez-le entier et gardez sa symétrie. Son : métier, aiguille, ciseau ou pinceau au travail, une cour derrière.',
      design:
        'Bougez par construction : les éléments glissent sur les axes de la mise en page, s’emboîtent, se divisent, pivotent sur un vrai point ; la caméra file le long d’un bord ou monte un mur. Quand tout bouge, l’ordre se perd : bougez-en un, les autres répondent, et finissez le plan sur une image digne d’une affiche. Son : clics secs, loquet, bois, verre, acier.',
      animation:
        'Passez de pose en pose : petit élan, changement vif, puis un arrêt où seuls les yeux, les cheveux ou le tissu bougent, tandis que le décor défile à son rythme. Une figure lissée partout pareil semble flotter : le poids mène, les parties souples traînent. Sans personnage, les marques sautent et changent d’image en image. Son : pas, tissu, un coup net par contact.',
      genre:
        'La lumière donne l’ambiance avant tout objet : elle balaie, luit, vacille ou lâche, et le sujet lui répond ; la caméra découvre les choses derrière un bord ou le long d’une trace. Tous les accessoires du genre à la fois font un magasin de costumes : un indice par plan, le reste hors champ. Son : la pièce ou la météo, puis un bruit encore inexpliqué.',
      literature:
        'Racontez par ce que les gens laissent : une porte entrouverte, la vapeur d’une tasse, une lampe qui s’éteint ; la caméra va d’un détail à son sens, et une coupe répond à une question ou la retarde. Une image qui répète les mots à côté n’ajoute rien : montrez l’instant d’avant ou d’après. Son : une page, une plume, des pas à côté, puis le silence.',
      profession:
        'Montrez le travail dans son vrai ordre : l’outil prend, fait un geste précis, et le résultat reste visible ; la caméra va de l’établi au point de contact et revient. Poignées de main et icônes flottantes vont à tous les métiers : filmez le seul geste propre à celui-ci, dans la lumière de son lieu. Son : l’outil sur sa matière, l’atelier au travail.',
      'world-contemporary':
        'Bougez comme le lieu : une enseigne s’allume par parties, un panneau peint défile, un rideau de fer se lève, une étiquette claque ; la caméra passe à hauteur d’yeux et s’arrête sur une chose. Un tas de symboles nationaux fait un stand de souvenirs : prenez un objet quotidien, que ses couleurs et son usure disent le lieu. Son : trafic, voix, une radio.',
    },
  },
  check: {
    strongest:
      'Réservez les effets les plus marqués du style à l’élément que l’on doit voir en premier ; gardez le texte courant et les petits détails simples et lisibles.',
    share: 'environ {pct} %',
    ratio: 'Échelle typographique : chaque taille vaut {ratio} fois celle du niveau inférieur.',
    tiers: {
      display: 'Très grands titres',
      heading: 'Titres',
      label: 'Libellés',
      body: 'Texte courant',
    },
    cases: {
      upper: 'tout en capitales',
      lower: 'en minuscules',
      title: 'majuscules aux mots principaux',
      sentence: 'majuscule en début de phrase',
      'small-caps': 'petites capitales',
    },
    tier: '{tier} : {case}, approche de {tracking} em, interligne de {leading}',
    title: 'À vérifier avant de terminer',
    colours: 'Uniquement ces couleurs :',
    shares: 'Uniquement ces couleurs, chacune couvrant environ la part de surface indiquée :',
    fonts: 'Utilisez uniquement ces polices et graisses : {fonts}.',
    pairs: 'Texte courant uniquement dans ces paires de couleurs (4.5:1) :',
    large:
      'Pour les titres et le texte de grande taille, vous pouvez aussi utiliser ces paires d’un contraste d’au moins 3:1 :',
    pair: '{fg} sur {bg} ({ratio}:1)',
    buttons:
      'Libellés de bouton sur {bg} : aucune couleur n’atteint 4.5:1 ; {fg} offre le meilleur contraste ({ratio}:1), alors composez-les en gros caractères gras.',
    avoid: 'À éviter',
    preview:
      'Si vous pouvez prévisualiser ou générer un rendu, examinez-le et corrigez tout ce qui ne respecte pas cette liste.',
  },
  never: {
    items: {
      colour: 'Palettes de couleurs',
      fonts: 'Associations de polices',
      layout: 'Mises en page',
      motion: 'Mouvement',
      texture: 'Textures',
      ornaments: 'Ornements',
      charts: 'Styles de graphiques',
    },
    hues: 'Une couleur principale ou d’accent dans ces teintes : {hues}',
    hue: {
      red: 'rouge',
      orange: 'orange',
      yellow: 'jaune',
      green: 'vert',
      cyan: 'cyan',
      blue: 'bleu',
      purple: 'violet',
      pink: 'rose',
    },
    flags: {
      gradient: 'Remplissages en dégradé',
      shadow: 'Ombres de toute sorte',
      'soft-shadow': 'Ombres douces et floues (les ombres décalées à bord net sont admises)',
      glow: 'Halos lumineux',
    },
    rounded: 'Coins arrondis',
    radius: 'Coins dont le rayon dépasse {pct} % du petit côté',
  },
}
