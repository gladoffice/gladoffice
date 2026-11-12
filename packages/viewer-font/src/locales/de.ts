// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Schriftansichten',
  info: 'Info',
  sample: 'Muster',
  glyphs: 'Glyphen',
  family: 'Schriftfamilie',
  style: 'Schnitt',
  version: 'Version',
  designer: 'Designer',
  license: 'Lizenz',
  glyphCount: 'Glyphen',
  unitsPerEm: 'Einheiten pro Em',
  scripts: 'Schriftsysteme',
  axes: 'Variable Achsen',
  sampleText: 'Mustertext',
  sampleDefault: 'Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich',
  noGlyphs: 'Diese Schriftart enthält keine Zeichen.',
  copied: '{char} kopiert',
  unknown: 'Diese Datei ist keine Schriftart, die GladOffice lesen kann.',
  collection: 'Schriftsammlungen werden nicht unterstützt.',
  corrupt: 'Die Schriftart ist beschädigt und kann nicht gelesen werden.',
} satisfies Record<keyof typeof en, string>
