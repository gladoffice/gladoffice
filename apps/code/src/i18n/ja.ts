// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: '行を折り返す',
  preview: 'プレビュー',
  find: '検索',
  syntax: '構文',
  plainText: 'プレーンテキスト',
  position: '{line}行、{col}列',
  print: '印刷…',
  exportWord: 'Wordとしてエクスポート…',
  checkSpelling: 'スペルチェック',
  outline: 'アウトライン',
  noHeadings: '見出しはまだありません',
  diagram: 'ダイアグラム',
  previewOf: '{name}のプレビュー',
  remoteNotLoaded: 'このプレビューでは、他のサイトのコンテンツは読み込まれません。',
  editorLabel: '{name}のテキスト',
  notText: '「{name}」はUTF-8またはUTF-16のテキストファイルではないため、ここでは編集できません。',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
