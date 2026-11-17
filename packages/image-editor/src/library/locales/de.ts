// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Kategorien',
  count: '{count, plural, one {# Bild} other {# Bilder}}',
  searching: 'Suche läuft…',
  clear: 'Zurücksetzen',
} satisfies Record<keyof typeof en, string>
