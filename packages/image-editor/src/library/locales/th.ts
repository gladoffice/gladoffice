// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'หมวดหมู่',
  libraryCount: '{count, plural, other {# รูปภาพ}}',
  librarySearching: 'กำลังค้นหา…',
  libraryClear: 'ล้าง',
} satisfies Record<keyof typeof en, string>
