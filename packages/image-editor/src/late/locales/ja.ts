// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '角度を指定して回転',
  rotateAngleField: '角度',
  rotateAngleHint: '正の値は時計回り、負の値は反時計回りに回転します。',
  transform: '変形',
  adjustments: '調整',
  imageRotation: '画像の回転',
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
  aiFill: 'AI',
  aiFillHint:
    'AIモデルで不要な物や汚れを取り除きます。初回利用時にモデルをダウンロードします（約14 MB）。',
  aiFillHintInApp: 'AIモデルで不要な物や汚れを取り除きます。',
  searchCommands: 'コマンドを検索',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
