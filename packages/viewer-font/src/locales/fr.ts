// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Affichages de la police',
  info: 'Infos',
  sample: 'Aperçu',
  glyphs: 'Glyphes',
  family: 'Famille',
  style: 'Style',
  version: 'Version',
  designer: 'Créateur',
  license: 'Licence',
  glyphCount: 'Glyphes',
  unitsPerEm: 'Unités par em',
  scripts: 'Écritures',
  axes: 'Axes variables',
  sampleText: 'Texte d’aperçu',
  sampleDefault: 'Portez ce vieux whisky au juge blond qui fume',
  noGlyphs: 'Cette police ne contient aucun caractère.',
  copied: '{char} copié',
  unknown: 'Ce fichier n’est pas une police que GladOffice peut lire.',
  collection: 'Les collections de polices ne sont pas prises en charge.',
  corrupt: 'La police est endommagée et ne peut pas être lue.',
} satisfies Record<keyof typeof en, string>
