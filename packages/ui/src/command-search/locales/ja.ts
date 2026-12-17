// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'コマンドを検索',
  placeholder: 'コマンドを検索',
  results: 'コマンド',
  noResults: '該当する結果がありません',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'ショートカット：{key}',
  contextMenu: '右クリックメニュー内',
  unavailable: 'ここでは現在利用できません',
  runCommand: 'コマンドを実行',
  quickAccess: 'クイックアクセス',
  saveAsType: '{format}として保存',
  topBar: '上部バー',
} satisfies Record<keyof typeof en, string>
