// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '効果音ライブラリ',
  categories: 'カテゴリ',
  all: 'すべて',
  search: '効果音を検索',
  clear: 'クリア',
  count: '{count, plural, other {効果音#件}}',
  empty: '一致する効果音はありません',
  play: '{name}を再生',
  stop: '{name}を停止',
  category_interface: 'インターフェース',
  category_transitions: 'トランジション',
  category_nature: '自然',
  category_objects: 'オブジェクト',
  category_people: '人物',
  category_music: '音楽',
  category_cartoon: 'カートゥーン',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
