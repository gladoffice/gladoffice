// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'ビデオ',
  play: '再生',
  pause: '一時停止',
  frameBack: '前のフレーム',
  frameForward: '次のフレーム',
  position: '再生位置',
  speed: '速度',
  volume: '音量',
  mute: 'ミュート',
  unmute: 'ミュート解除',
  fullScreen: '全画面表示',
  exitFullScreen: '全画面表示を終了',
  markStart: '開始位置を設定',
  markEnd: '終了位置を設定',
  clearPart: '範囲をクリア',
  part: '範囲: {start} – {end}',
  saveFrame: 'フレームをPNGとして保存',
  editFrame: '画像でフレームを編集',
  cannotPlay: 'このブラウザーではこのビデオを再生できません',
  damaged: 'このファイルは破損しているか、動画ではないようです',
  noPicture: 'このブラウザーでは動画の映像を表示できませんが、音声は再生されます',
  noPictureSilent: 'このブラウザーでは動画の映像を表示できません',
  saveFailed: 'このビデオをこの形式で保存できませんでした',
  noSound:
    'このブラウザーでは{format}用の音声をエンコードできません。保存されたビデオには音声がありません',
  scaledDown:
    'このブラウザーではこのビデオサイズで{format}をエンコードできません。{width} × {height}で保存されました',
  // English until translated
  opusSound:
    'このブラウザーではAACでエンコードできないため、音声はOpus形式です。一部のプレーヤーやアプリでは再生できない場合があります',
  installAdvice:
    'MP4（H.264とAAC）に対応させるには、端末で{command}を実行し、GladOfficeを再起動してください。',
  installAdviceGeneric:
    'MP4（H.264とAAC）に対応させるには、お使いのディストリビューションが提供するGStreamer Badプラグインをインストールし、GladOfficeを再起動してください。',
} satisfies Record<keyof typeof en, string>
