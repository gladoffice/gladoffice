// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'カウントダウン',
  stopwatch: 'ストップウォッチ',
  timer: 'タイマー',
  hours: '時間',
  minutes: '分',
  seconds: '秒',
  start: '開始',
  pause: '一時停止',
  goOn: '再開',
  startOver: '最初から',
  moreTime: '{time}追加',
  stopSound: '音を止める',
  remove: 'このタイマーを削除',
  endsAt: '{time}に終了',
  paused: '一時停止中',
  over: '時間になりました',
  sound: '終了時に音を鳴らす',
  notification: '終了時に通知する',
  notificationBlocked:
    'GladOfficeの通知はオフになっています。ブラウザーまたはパソコンの設定で通知を許可できます。',
  fullScreen: '全画面表示',
  leaveFullScreen: '全画面表示を終了',
  stop: '停止',
  lap: 'ラップ',
  laps: 'ラップ一覧',
  lapTime: 'タイム',
  total: '合計',
  reset: 'リセット',
} satisfies Record<keyof typeof en, string>
