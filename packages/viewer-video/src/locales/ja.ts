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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'このビデオをこの形式で保存できませんでした',
  noSound:
    'このブラウザーでは{format}用の音声をエンコードできません。保存されたビデオには音声がありません',
  scaledDown:
    'このブラウザーではこのビデオサイズで{format}をエンコードできません。{width} × {height}で保存されました',
} satisfies Record<keyof typeof en, string>
