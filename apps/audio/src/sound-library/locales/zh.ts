// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '音效库',
  categories: '类别',
  all: '全部',
  search: '搜索音效',
  clear: '清除',
  count: '{count, plural, other {#个音效}}',
  empty: '没有匹配的音效',
  play: '播放{name}',
  stop: '停止播放{name}',
  category_interface: '界面',
  category_transitions: '转场',
  category_nature: '自然',
  category_objects: '物品',
  category_people: '人物',
  category_music: '音乐',
  category_cartoon: '卡通',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
