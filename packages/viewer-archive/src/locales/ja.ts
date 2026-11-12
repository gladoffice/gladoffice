// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'アーカイブの内容',
  filter: '絞り込み',
  extract: '展開',
  extractAll: 'すべて展開',
  name: '名前',
  size: 'サイズ',
  packed: '圧縮後',
  modified: '更新日時',
  empty: 'このアーカイブは空です。',
  noMatch: '一致する項目がありません。',
  tooLarge: '大きすぎて展開できません',
  extracting: '{total}個中{done}個を展開中…',
  extracted: '{count, plural, other {#個のファイルを展開しました。}}',
  encrypted: 'このアーカイブは暗号化されているため開けません。',
  rar: 'RARアーカイブには対応していません。',
  unknown: 'このファイルはGladOfficeで読み込めるアーカイブではありません。',
  corrupt: 'アーカイブが破損しているため読み込めません。',
  method: 'この項目はGladOfficeで展開できない方式で圧縮されています。',
  tooLargeEntry: 'この項目は大きすぎて展開できません。',
  tooLargeArchive: 'このアーカイブは大きすぎて開けません。',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
