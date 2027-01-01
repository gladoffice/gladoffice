// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: '日付',
  chooseDate: '日付を選択',
  previousMonth: '前の月',
  nextMonth: '次の月',
  time: '{city}の時刻',
  now: '現在時刻',
  copy: 'すべての都市の時刻をコピー',
  add: '都市、国または地域を追加',
  nothingFound:
    '都市が見つかりませんでした。近くの大きな都市名か、国名や地域名で検索してください。',
  yourTime: '自分の現地時刻',
  remove: '{city}を削除',
  workingHours: '勤務時間：{from}～{to}',
  everyone: '共通の勤務時間',
  nobody: 'すべての都市で勤務時間が重なる時間帯はありません。',
  forward: '{date}に時計を{time}進めます',
  back: '{date}に時計を{time}戻します',
} satisfies Record<keyof typeof en, string>
