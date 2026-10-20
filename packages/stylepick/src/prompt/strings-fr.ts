// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in French (docs/spec/stylepick.md 8.1). */
import type { PromptKind, PromptStrings } from './style-prompt'

const KIND_FR: Record<PromptKind, string> = {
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
  subject:
    'Rédigez chaque consigne d’image selon ce modèle, en remplaçant `{subject}` par une phrase simple qui nomme tous les éléments devant apparaître, par exemple : "Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book." Les images ne doivent contenir ni texte, ni logos, ni visages.',
}
