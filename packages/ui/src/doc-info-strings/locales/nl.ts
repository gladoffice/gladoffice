// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Auteurs',
  authorName: 'Naam',
  authorRole: 'Rol',
  addAuthor: 'Auteur toevoegen',
  removeAuthor: 'Verwijderen',
  description: 'Beschrijving',
  language: 'Taal',
  languageError: 'Gebruik taaltags zoals en of zh-Hans, gescheiden door komma’s.',
  limitError: 'Gebruik maximaal 100 vermeldingen van elk hoogstens 4.096 tekens.',
  license: 'Licentie',
  licenseError: 'Gebruik een SPDX-licentie-expressie, zoals CC-BY-4.0 of MIT OR Apache-2.0.',
  licenseText: 'Licentietekst',
  source: 'Bron',
  roleAuthor: 'Auteur',
  roleComposer: 'Componist',
  roleLyricist: 'Tekstschrijver',
  roleArranger: 'Arrangeur',
  roleArtist: 'Artiest',
  roleEditor: 'Redacteur',
  roleTranslator: 'Vertaler',
  roleIllustrator: 'Illustrator',
} satisfies Record<keyof typeof en, string>
