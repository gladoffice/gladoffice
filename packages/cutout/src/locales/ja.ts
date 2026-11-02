// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: '背景の削除',
  method: '方法',
  oneClick: 'ワンクリックで削除',
  byColor: '色を指定して削除',
  original: '元の画像',
  result: '結果',
  firstUse: '初回のみ約{size}をダウンロード',
  downloading: 'ダウンロード中…{percent}%',
  finding: '被写体を検出中…',
  failed:
    'この端末では「ワンクリックで削除」が動作しません。「色を指定して削除」をお試しください。',
  cannotChange: 'この画像はここでは変更できません。',
  colorToRemove: '削除する色',
  clickColor: '削除する色をクリック',
  tolerance: '許容値',
  fromEdges: '端に接している部分のみ',
  apply: '適用',
  cancel: 'キャンセル',
  close: '閉じる',
} satisfies Record<keyof typeof en, string>
