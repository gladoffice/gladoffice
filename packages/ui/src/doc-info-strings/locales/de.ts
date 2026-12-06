// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autoren',
  authorName: 'Name',
  authorRole: 'Rolle',
  addAuthor: 'Autor hinzufügen',
  removeAuthor: 'Entfernen',
  description: 'Beschreibung',
  language: 'Sprache',
  languageError: 'Sprachkennungen wie en oder zh-Hans durch Kommas trennen.',
  limitError: 'Höchstens 100 Einträge mit jeweils bis zu 4.096 Zeichen angeben.',
  license: 'Lizenz',
  licenseError: 'Verwenden Sie einen SPDX-Lizenzausdruck wie CC-BY-4.0 oder MIT OR Apache-2.0.',
  licenseText: 'Lizenztext',
  source: 'Quelle',
  roleAuthor: 'Autor',
  roleComposer: 'Komponist',
  roleLyricist: 'Liedtexter',
  roleArranger: 'Arrangeur',
  roleArtist: 'Künstler',
  roleEditor: 'Herausgeber',
  roleTranslator: 'Übersetzer',
  roleIllustrator: 'Illustrator',
} satisfies Record<keyof typeof en, string>
