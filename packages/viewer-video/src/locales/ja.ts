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
  saveFailed: 'このビデオをこの形式で保存できませんでした',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
