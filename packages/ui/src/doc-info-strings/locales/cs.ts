// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autoři',
  authorName: 'Jméno',
  authorRole: 'Role',
  addAuthor: 'Přidat autora',
  removeAuthor: 'Odebrat',
  description: 'Popis',
  language: 'Jazyk',
  languageError: 'Použijte jazykové značky jako en nebo zh-Hans a oddělte je čárkami.',
  limitError: 'Zadejte nejvýše 100 položek o délce nejvýše 4 096 znaků.',
  license: 'Licence',
  licenseError: 'Použijte licenční výraz SPDX, například CC-BY-4.0 nebo MIT OR Apache-2.0.',
  licenseText: 'Text licence',
  source: 'Zdroj',
  roleAuthor: 'Autor',
  roleComposer: 'Skladatel',
  roleLyricist: 'Textař',
  roleArranger: 'Aranžér',
  roleArtist: 'Umělec',
  roleEditor: 'Redaktor',
  roleTranslator: 'Překladatel',
  roleIllustrator: 'Ilustrátor',
} satisfies Record<keyof typeof en, string>
