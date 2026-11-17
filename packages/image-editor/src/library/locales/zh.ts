// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: '类别',
  libraryCount: '{count, plural, other {#张图片}}',
  librarySearching: '正在搜索…',
  libraryClear: '清除',
} satisfies Record<keyof typeof en, string>
