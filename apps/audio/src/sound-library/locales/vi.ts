// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Danh mục',
  all: 'Tất cả',
  search: 'Search sounds',
  clear: 'Xóa',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Phát {name}',
  stop: 'Dừng {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Thiên nhiên',
  category_objects: 'Đồ vật',
  category_people: 'Người',
  category_music: 'Âm nhạc',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
