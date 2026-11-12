// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Lettertypeweergaven',
  info: 'Info',
  sample: 'Voorbeeld',
  glyphs: 'Tekens',
  family: 'Familie',
  style: 'Stijl',
  version: 'Versie',
  designer: 'Ontwerper',
  license: 'Licentie',
  glyphCount: 'Tekens',
  unitsPerEm: 'Eenheden per em',
  scripts: 'Schriften',
  axes: 'Variabele assen',
  sampleText: 'Voorbeeldtekst',
  sampleDefault: 'Pa’s wijze lynx bezag vroom het fikse aquaduct',
  noGlyphs: 'Dit lettertype bevat geen tekens.',
  copied: '{char} gekopieerd',
  unknown: 'Dit bestand is geen lettertype dat GladOffice kan lezen.',
  collection: 'Lettertypecollecties worden niet ondersteund.',
  corrupt: 'Het lettertype is beschadigd en kan niet worden gelezen.',
} satisfies Record<keyof typeof en, string>
