// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'श्रेणियाँ',
  count: '{count, plural, one {# इमेज} other {# इमेज}}',
  searching: 'खोज जारी है…',
  clear: 'साफ़ करें',
} satisfies Record<keyof typeof en, string>
