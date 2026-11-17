// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'หมวดหมู่',
  count: '{count, plural, other {# รูปภาพ}}',
  searching: 'กำลังค้นหา…',
  clear: 'ล้าง',
} satisfies Record<keyof typeof en, string>
