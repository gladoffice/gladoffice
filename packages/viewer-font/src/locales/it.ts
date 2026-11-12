// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Viste del carattere',
  info: 'Info',
  sample: 'Esempio',
  glyphs: 'Glifi',
  family: 'Famiglia',
  style: 'Stile',
  version: 'Versione',
  designer: 'Designer',
  license: 'Licenza',
  glyphCount: 'Glifi',
  unitsPerEm: 'Unità per em',
  scripts: 'Sistemi di scrittura',
  axes: 'Assi variabili',
  sampleText: 'Testo di esempio',
  sampleDefault: 'Quel fez sghembo copre davanti',
  noGlyphs: 'Questo carattere non associa alcun carattere di testo.',
  copied: 'Copiato {char}',
  unknown: 'Questo file non è un carattere che GladOffice può leggere.',
  collection: 'Le raccolte di caratteri non sono supportate.',
  corrupt: 'Il carattere è danneggiato e non può essere letto.',
} satisfies Record<keyof typeof en, string>
