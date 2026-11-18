// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'カテゴリ',
  all: 'すべて',
  search: 'Search sounds',
  clear: 'クリア',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '{name}を再生',
  stop: '{name}を停止',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: '自然',
  category_objects: 'オブジェクト',
  category_people: '人物',
  category_music: '音楽',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
