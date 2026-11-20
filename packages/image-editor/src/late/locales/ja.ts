// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: '角度を指定して回転',
  rotateAngleField: '角度',
  rotateAngleHint: '正の値は時計回り、負の値は反時計回りに回転します。',
  transform: '変形',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: '角をドラッグして変形、Shift+ドラッグで拡大縮小、内側をドラッグで移動',
  textHint: '入力後にCtrl+Enterを押すか、外側をクリックします',
  copyPressKeys: 'ここではクリップボードに書き込めません。代わりに{keys}を押してください。',
  removingBackground: '背景を削除中…',
  magneticHint: 'クリックで開始し、境界に沿って移動、ダブルクリックまたはEnterで閉じます',
  penHint: 'クリックでポイントを追加、ドラッグでスムーズなポイントを作成、最初のポイントをクリックで閉じます',
  warpHint: 'ポイントをドラッグして画像を曲げます。Enterで適用、Escで取り消します',
  sampleAllLayers: '全レイヤーを対象',
  swapSides: '幅と高さを入れ替え',
  foregroundToTransparent: '描画色から透明',
  batchFailed: '画像をエクスポートできませんでした: {error}',
  batchProgress: '{current}/{total}',
} satisfies Record<keyof typeof en, string>
