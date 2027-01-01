// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: '画像を生成',
  fillTitle: '生成塗りつぶし',
  prompt: '画像の説明を入力',
  fillPrompt: '選択範囲に入れる内容を説明',
  shape: '形',
  fromFrame: 'フレームの形',
  landscape: '横長',
  square: '正方形',
  portrait: '縦長',
  model: 'モデルID',
  cost: '「生成」を押すと、説明がご自身のAIプロバイダーである{provider}に送信され、画像の料金が請求されます。',
  fillCost:
    '「生成」を押すと、説明と選択範囲の周辺の画像がご自身のAIプロバイダーである{provider}に送信され、画像の料金が請求されます。',
  generate: '生成',
  cancel: 'キャンセル',
  close: '閉じる',
  started: 'Generating the picture…',
  working:
    '画像を生成しています…{seconds}秒。キャンセルしても{provider}から料金が請求される場合があります。',
  refused:
    '{provider}のコンテンツ規定により、この説明は拒否されました。変更して、もう一度お試しください。',
  noPicture:
    '{provider}から画像が返されませんでした。説明が拒否された可能性があります。変更して、もう一度お試しください。',
  changed:
    'AIの設定が変更されたため、何も送信しませんでした。このウィンドウを閉じて、もう一度お試しください。',
  change: '既存の画像を変更',
  changePrompt: '変更する内容を説明',
  changeCost:
    '「生成」を押すと、説明と既存の画像（トリミング後の状態で、フィルターと図形の形は反映なし）がご自身のAIプロバイダーである{provider}に送信され、画像の料金が請求されます。',
  count: '候補の枚数',
  each: '{provider}から画像1枚ごとに料金が請求されます。',
  choose:
    '使う画像を選んでください。ほかの画像は保持されません。「キャンセル」を押すとすべて破棄されます。',
  option: '画像{number}',
  unreadable: 'この画像を読み込めなかったため、何も送信しませんでした。',
} satisfies PictureStrings
