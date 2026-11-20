// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'テキスト認識（OCR）',
  ocrTitle: 'テキスト認識',
  ocrLanguage: '言語',
  ocrArea: '範囲',
  ocrAreaSelection: '選択範囲',
  ocrAreaWhole: '画像全体',
  ocrRecognise: '認識する',
  ocrRecognising: 'テキストを認識中…{percent}',
  ocrResult: '認識したテキスト',
  ocrNothing: 'テキストが見つかりませんでした。',
  ocrFailed: 'テキストを認識できませんでした。接続を確認して再試行してください。',
  ocrCopied: 'コピーしました',
  ocrAddLayers: 'テキストレイヤーとして追加',
} satisfies Record<keyof typeof en, string>
