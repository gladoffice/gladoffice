// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autori',
  authorName: 'Nome',
  authorRole: 'Ruolo',
  addAuthor: 'Aggiungi autore',
  removeAuthor: 'Rimuovi',
  description: 'Descrizione',
  language: 'Lingua',
  languageError: 'Usa tag di lingua come en o zh-Hans, separati da virgole.',
  limitError: 'Usa al massimo 100 voci, ognuna di massimo 4096 caratteri.',
  license: 'Licenza',
  licenseError: 'Usa un’espressione di licenza SPDX come CC-BY-4.0 o MIT OR Apache-2.0.',
  licenseText: 'Testo della licenza',
  source: 'Origine',
  roleAuthor: 'Autore',
  roleComposer: 'Compositore',
  roleLyricist: 'Paroliere',
  roleArranger: 'Arrangiatore',
  roleArtist: 'Artista',
  roleEditor: 'Curatore',
  roleTranslator: 'Traduttore',
  roleIllustrator: 'Illustratore',
} satisfies Record<keyof typeof en, string>
