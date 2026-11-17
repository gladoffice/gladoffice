// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'カテゴリ',
  count: '{count, plural, other {画像#件}}',
  searching: '検索中…',
  clear: 'クリア',
} satisfies Record<keyof typeof en, string>
