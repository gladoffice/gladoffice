// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: '카테고리',
  all: '전체',
  search: 'Search sounds',
  clear: '지우기',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '{name} 재생',
  stop: '{name} 정지',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: '자연',
  category_objects: '사물',
  category_people: '인물',
  category_music: '음악',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
