// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: '类别',
  all: '全部',
  search: 'Search sounds',
  clear: '清除',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '播放{name}',
  stop: '停止播放{name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: '自然',
  category_objects: '物品',
  category_people: '人物',
  category_music: '音乐',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
