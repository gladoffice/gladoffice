// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Categorías',
  libraryCount: '{count, plural, one {# imagen} many {# imágenes} other {# imágenes}}',
  librarySearching: 'Buscando…',
  libraryClear: 'Borrar',
} satisfies Record<keyof typeof en, string>
