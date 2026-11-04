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
  forUserKind: (name, kind) =>
    `Concevez ${kind === 'site' || kind === 'doc' ? 'un' : 'une'} ${KIND_FR[kind]} dans le style ${name}.`,
  guide: {
    process: 'Méthode',
    processLines: [
      '1. Avant toute mise en page, notez de quoi il s’agit, qui l’utilise et où, ce qu’il faut comprendre en trois secondes et le parti pris marquant de ce style dont on se souviendra.',
      '2. Imaginez la version que tout le monde ferait, puis faites-en une autre : laissez le style dicter la composition, plutôt que de simplement recolorer une mise en page toute faite.',
      '3. Utilisez un contenu réel et précis (noms, lieux, dates, prix). Pas de lorem ipsum, Acme ou Jane Doe, ni de témoignages, récompenses ou statistiques inventés. Omettez les faits qui ne vous ont pas été fournis au lieu de les inventer ; aucun blanc ni mention « à confirmer ».',
      '4. Passez l’ensemble en revue une fois avant de répondre. Avec le visuel flouté, l’élément principal se lit-il toujours en premier ? Pourrait-il convenir tel quel à un autre sujet ? Chaque élément a-t-il une fonction ? Le style a-t-il été atténué ? Corrigez tout en une seule passe, puis arrêtez-vous.',
    ],
    craft: 'Règles de réalisation',
    craftLines: [
      '- Typographie : uniquement les polices ci-dessus ; chaque niveau fait au moins 1.3 fois le suivant ; titres sur trois lignes au plus ; interligne du texte courant de 1.4 à 1.6 (1.6 à 1.8 pour le chinois, le japonais et le coréen), 45 à 75 caractères par ligne ; mise en valeur par la graisse ou la taille, jamais par un seul mot recoloré.',
      '- Espacement : une seule échelle (4, 8, 16, 24, 32, 48, 64, 96 px) ; serré au sein des groupes, généreux entre eux, davantage au-dessus d’un titre qu’en dessous ; quelques lignes d’alignement communes.',
      '- Couleurs : respectez les rôles de la palette ci-dessus. Contraste du texte courant d’au moins 4.5:1 avec ce qui se trouve réellement derrière, 3:1 pour les grands textes ; sur une image, le texte ne se place que sur une zone calme ou un voile de contraste.',
      '- Textes : courts et concrets, un titre propre à ce seul sujet, des boutons qui disent ce qu’ils font. Aucun mot creux (elevate, seamless, unleash, next-gen), aucun slogan du type "Not X. Y.".',
      '- Images : dans le médium propre au style et avec un langage visuel commun ; peu nombreuses, grandes, chacune utile ; les objets isolés sont détourés ; aucun élément important coupé par le cadrage. Ni texte, logos, marques ou personnes réelles, ni assemblages de formes élémentaires. Si vous ne pouvez pas produire d’images, rédigez pour chacune une consigne selon le modèle ci-dessus et laissez un cadre légendé.',
      '- Évitez les tics visuels habituels de l’AI, sauf si le style les appelle : un libellé en capitales au-dessus de chaque titre, des "01 —" ou "02 / 06" décoratifs, des bandeaux "A · B · C", des flèches ajoutées aux boutons, trois cartes identiques avec icône sur une même ligne, des cartes dans des cartes, des dégradés du violet au bleu, des lueurs, des icônes emoji.',
      '- Variété : faites varier la composition entre les pages et les sections, jamais deux fois de suite la même mise en page ; pas de section d’ouverture centrée, de grille de cartes ou de mise en page en deux moitiés égales par défaut.',
      '- Si vous pouvez joindre des images, ajoutez deux ou trois images d’exemple de ce style comme références de médium, de couleur et de texture, sans reprendre leurs sujets.',
    ],
    kind: {
      site: {
        title: 'Pour un site web',
        lines: [
          '- Une page responsive fonctionnelle en HTML et CSS : de 320 px de large aux grands écrans, sans défilement horizontal, une seule colonne sur téléphone ; texte courant de 16 à 18 px, rien sous 14 px ; titres de section d’au moins 32 px sur ordinateur.',
          '- Le premier écran dit de quoi il s’agit et propose une seule action principale. Évitez l’enchaînement automatique section d’ouverture, trois fonctionnalités, témoignages, appel à l’action : chaque section a sa propre composition et sa raison d’être.',
          '- Tout ce qui mène à une adresse est un lien <a href>, même présenté comme un bouton ; les liens vers d’autres sites s’ouvrent dans un nouvel onglet (rel="noopener noreferrer"). Tous les liens et boutons ont des états de survol et de focus visibles qui ne les déplacent pas et ne masquent pas leur texte, un curseur en forme de main et une zone cible de 44 px.',
          '- Avec une palette claire et une palette sombre, suivez prefers-color-scheme et vérifiez le contraste dans les deux modes.',
          '- Animation : brève (150 à 500 ms, transform et opacity), apparitions une seule fois, aucun mouvement sans fin ; respectez prefers-reduced-motion ; contenu visible sans JavaScript.',
          '- Filets, points, blocs et cadres en CSS, pas en SVG ni en images ; icônes d’un seul jeu, d’une même épaisseur de trait ; HTML sémantique, textes alternatifs, libellés au-dessus des champs.',
          '- Vérifiez le résultat à 320, 390, 768 et 1280 px.',
        ],
      },
      deck: {
        title: 'Pour une présentation',
        lines: [
          '- Diapositives au format 16:9 (1920 × 1080). Commencez par le plan : pour chacune, son rôle, son titre, son message en une phrase et son visuel principal. Une idée par diapositive.',
          '- Les titres énoncent le message ("Réservations en hausse de 28 % depuis mai", pas "Réservations"), sur une ou deux lignes.',
          '- À 1920 px de large : titres de 56 à 96 px, texte courant d’au moins 28 px, rien sous 20 px, environ 40 mots par diapositive au maximum. Scindez une diapositive chargée plutôt que de réduire son texte.',
          '- Une seule grille et un seul système de marges pour toutes les diapositives ; titres et éléments récurrents restent au même endroit.',
          '- Au moins quatre familles de mises en page sur huit diapositives, jamais la même deux fois de suite, une diapositive sobre après une diapositive dense.',
          '- À partir de trois nombres, faites un graphique avec des libellés directement sur les données et la valeur clé mise en évidence ; les étapes deviennent un diagramme de flux ; un seul grand nombre peut occuper toute une diapositive.',
          '- Chaque diapositive contient des notes pour l’orateur : deux à quatre phrases indiquant quoi dire.',
          '- Terminez sur une vraie conclusion : une action, un contact ou une date.',
        ],
      },
      poster: {
        title: 'Pour une affiche ou un flyer',
        lines: [
          '- Livrez un plan de travail de taille fixe (par exemple A3 portrait ou 1080 × 1350 px), pas une page qui défile.',
          '- Un élément dominant, l’image ou le titre, et trois niveaux clairs : titre, informations clés, petites mentions. L’ensemble se lit en une demi-seconde à 300 px de large et à quelques mètres de distance.',
          '- Un titre de quelques mots ; date, lieu et modalités de participation regroupés là où le regard termine son parcours.',
          '- Une idée visuelle plutôt qu’un décor : l’image et les mots forment une seule composition.',
          '- Tous les éléments importants en retrait d’au moins 5 % par rapport aux bords ; pour l’impression, ajoutez 3 mm de fond perdu et gardez les petites mentions à 8 pt ou plus.',
          '- Aucun texte sur les zones chargées d’une image ; un contraste qui résiste à l’impression et à la lumière du jour.',
        ],
      },
      social: {
        title: 'Pour une publication sur les réseaux sociaux',
        lines: [
          '- Utilisez les dimensions de la plateforme : 1080 × 1080, 1080 × 1350 ou 1080 × 1920 pour une story (aucun texte essentiel dans les 220 px du haut ni les 300 px du bas).',
          '- La publication arrête le défilement en une demi-seconde : un sujet, un message, un titre de trois à huit mots en 80 px ou plus, rien sous 24 px.',
          '- Un carrousel s’ouvre sur une accroche, présente une idée par diapositive et se termine sur l’étape suivante ; un seul système visuel, une composition différente sur chaque diapositive.',
          '- Un contraste fort et peu de mots ; pas de petites mentions, ni de liens ou de codes QR inutilisables dans un fil d’actualité.',
        ],
      },
      doc: {
        title: 'Pour un document',
        lines: [
          '- Pages A4 ou Lettre US avec des marges de 18 à 25 mm ; texte courant de 10 à 12 pt avec un interligne d’environ 1.45, lignes de 60 à 75 caractères ; niveaux de titres bien distincts, utilisables pour former une table des matières.',
          '- Le style s’exprime surtout sur la couverture, les titres, les filets et les accents ; les pages de texte restent sobres et lisibles, et s’impriment bien en niveaux de gris.',
          '- Commencez par un court chapeau qui énonce le propos ; mettez une citation ou un chiffre clé en grand pour en faire le point focal d’une page.',
          '- Tableaux avec des lignes d’en-tête, des nombres alignés avec leurs unités et aucun filet vertical ; figures accompagnées de légendes.',
          '- Les titres restent avec leur texte, aucune ligne isolée en haut ou en bas de page ; numéros de page et en-tête courant.',
          '- En HTML, ajoutez du CSS d’impression (taille et marges dans @page).',
        ],
      },
      card: {
        title: 'Pour une carte',
        lines: [
          '- Un petit format fixe (une invitation de 5 × 7 in, une carte de vœux, une carte de visite de 85 × 55 mm), un recto et, si nécessaire, un verso plus sobre.',
          '- Un message principal ; les informations essentielles (noms, date, heure, lieu, modalités de réponse) regroupées et bien lisibles, rien sous 7 pt sur une carte de visite ou 9 pt ailleurs.',
          '- Une image ou un ornement caractéristique du style ; les compositions centrées conviennent aux invitations et aux cartes de vœux.',
          '- Gardez le texte en retrait de 4 mm du trait de coupe et ajoutez 3 mm de fond perdu pour l’impression.',
        ],
      },
    },
  },
  subject:
    'Rédigez chaque consigne d’image selon ce modèle, en remplaçant `{subject}` par une phrase simple qui nomme tous les éléments devant apparaître, par exemple : "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." Les images ne doivent contenir ni texte, ni logos, ni visages.',
}
