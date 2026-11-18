// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'หมวดหมู่',
  all: 'ทั้งหมด',
  search: 'Search sounds',
  clear: 'ล้าง',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'เล่น {name}',
  stop: 'หยุด {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'ธรรมชาติ',
  category_objects: 'สิ่งของ',
  category_people: 'ผู้คน',
  category_music: 'ดนตรี',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
