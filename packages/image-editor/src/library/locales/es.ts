// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Categorías',
  count: '{count, plural, one {# imagen} many {# imágenes} other {# imágenes}}',
  searching: 'Buscando…',
  clear: 'Borrar',
} satisfies Record<keyof typeof en, string>
