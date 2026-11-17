// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: '카테고리',
  libraryCount: '{count, plural, other {이미지 #개}}',
  librarySearching: '검색 중…',
  libraryClear: '지우기',
} satisfies Record<keyof typeof en, string>
