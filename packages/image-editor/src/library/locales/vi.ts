// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Danh mục',
  libraryCount: '{count, plural, other {# ảnh}}',
  librarySearching: 'Đang tìm…',
  libraryClear: 'Xóa',
} satisfies Record<keyof typeof en, string>
