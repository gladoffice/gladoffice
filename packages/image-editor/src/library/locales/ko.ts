// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: '카테고리',
  count: '{count, plural, other {이미지 #개}}',
  searching: '검색 중…',
  clear: '지우기',
} satisfies Record<keyof typeof en, string>
