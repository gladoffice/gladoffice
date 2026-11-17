// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: '类别',
  count: '{count, plural, other {#张图片}}',
  searching: '正在搜索…',
  clear: '清除',
} satisfies Record<keyof typeof en, string>
