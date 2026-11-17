// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Categorias',
  count: '{count, plural, one {# imagem} many {# imagens} other {# imagens}}',
  searching: 'Pesquisando…',
  clear: 'Limpar',
} satisfies Record<keyof typeof en, string>
