// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '효과음 라이브러리',
  categories: '카테고리',
  all: '전체',
  search: '효과음 검색',
  clear: '지우기',
  count: '{count, plural, other {효과음 #개}}',
  empty: '일치하는 효과음이 없습니다',
  play: '{name} 재생',
  stop: '{name} 정지',
  category_interface: '인터페이스',
  category_transitions: '전환',
  category_nature: '자연',
  category_objects: '사물',
  category_people: '인물',
  category_music: '음악',
  category_cartoon: '카툰',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
