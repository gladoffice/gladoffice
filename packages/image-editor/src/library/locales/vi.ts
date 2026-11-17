// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Danh mục',
  count: '{count, plural, other {# ảnh}}',
  searching: 'Đang tìm…',
  clear: 'Xóa',
} satisfies Record<keyof typeof en, string>
