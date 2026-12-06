// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Autores',
  authorName: 'Nome',
  authorRole: 'Função',
  addAuthor: 'Adicionar autor',
  removeAuthor: 'Remover',
  description: 'Descrição',
  language: 'Idioma',
  languageError: 'Use etiquetas de idioma, como en ou zh-Hans, separadas por vírgulas.',
  limitError: 'Use no máximo 100 entradas de até 4.096 caracteres cada.',
  license: 'Licença',
  licenseError: 'Use uma expressão de licença SPDX, como CC-BY-4.0 ou MIT OR Apache-2.0.',
  licenseText: 'Texto da licença',
  source: 'Fonte',
  roleAuthor: 'Autor',
  roleComposer: 'Compositor',
  roleLyricist: 'Letrista',
  roleArranger: 'Arranjador',
  roleArtist: 'Artista',
  roleEditor: 'Editor',
  roleTranslator: 'Tradutor',
  roleIllustrator: 'Ilustrador',
} satisfies Record<keyof typeof en, string>
