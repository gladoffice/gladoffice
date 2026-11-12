// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Zobrazení písma',
  info: 'Informace',
  sample: 'Ukázka',
  glyphs: 'Glyfy',
  family: 'Rodina',
  style: 'Styl',
  version: 'Verze',
  designer: 'Návrhář',
  license: 'Licence',
  glyphCount: 'Glyfy',
  unitsPerEm: 'Jednotek na em',
  scripts: 'Skripty',
  axes: 'Proměnné osy',
  sampleText: 'Ukázkový text',
  sampleDefault: 'Příliš žluťoučký kůň úpěl ďábelské ódy',
  noGlyphs: 'Toto písmo nemapuje žádné znaky.',
  copied: 'Zkopírováno: {char}',
  unknown: 'Tento soubor není písmo, které GladOffice dokáže přečíst.',
  collection: 'Kolekce písem nejsou podporovány.',
  corrupt: 'Písmo je poškozené a nelze je přečíst.',
} satisfies Record<keyof typeof en, string>
