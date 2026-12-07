// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autorzy',
  authorName: 'Imię i nazwisko',
  authorRole: 'Rola',
  addAuthor: 'Dodaj autora',
  removeAuthor: 'Usuń',
  description: 'Opis',
  language: 'Język',
  languageError: 'Użyj znaczników języka, takich jak en lub zh-Hans, oddzielonych przecinkami.',
  limitError: 'Wpisz maksymalnie 100 pozycji, do 4 096 znaków każda.',
  license: 'Licencja',
  licenseError: 'Użyj wyrażenia licencji SPDX, na przykład CC-BY-4.0 lub MIT OR Apache-2.0.',
  licenseText: 'Tekst licencji',
  source: 'Źródło',
  roleAuthor: 'Autor',
  roleComposer: 'Kompozytor',
  roleLyricist: 'Autor tekstu',
  roleArranger: 'Aranżer',
  roleArtist: 'Artysta',
  roleEditor: 'Redaktor',
  roleTranslator: 'Tłumacz',
  roleIllustrator: 'Ilustrator',
} satisfies Record<keyof typeof en, string>
