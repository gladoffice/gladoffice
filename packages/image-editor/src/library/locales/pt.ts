// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Categorias',
  libraryCount: '{count, plural, one {# imagem} many {# imagens} other {# imagens}}',
  librarySearching: 'Pesquisando…',
  libraryClear: 'Limpar',
} satisfies Record<keyof typeof en, string>
