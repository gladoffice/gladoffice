// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Kategori',
  count: '{count, plural, other {# imej}}',
  searching: 'Mencari…',
  clear: 'Kosongkan',
} satisfies Record<keyof typeof en, string>
