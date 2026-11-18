// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'الفئات',
  libraryCount:
    '{count, plural, zero {# صور} one {# صورة} two {# صورتان} few {# صور} many {# صورة} other {# صورة}}',
  librarySearching: 'جارٍ البحث…',
  libraryClear: 'مسح',
} satisfies Record<keyof typeof en, string>
