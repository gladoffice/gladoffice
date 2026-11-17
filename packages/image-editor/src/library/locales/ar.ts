// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'الفئات',
  count:
    '{count, plural, zero {# صور} one {# صورة} two {# صورتان} few {# صور} many {# صورة} other {# صورة}}',
  searching: 'جارٍ البحث…',
  clear: 'مسح',
} satisfies Record<keyof typeof en, string>
