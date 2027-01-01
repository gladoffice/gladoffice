// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: '日期',
  chooseDate: '选择日期',
  previousMonth: '上个月',
  nextMonth: '下个月',
  time: '{city}的时间',
  now: '现在',
  copy: '复制同一时刻各城市的时间',
  add: '添加城市、国家或地区',
  nothingFound: '找不到城市。请试试附近较大的城市，或搜索所在的国家或地区。',
  yourTime: '你的时间',
  remove: '移除{city}',
  workingHours: '工作时间：{from}至{to}',
  everyone: '各城市共有的工作时段',
  nobody: '各城市的工作时间没有重叠。',
  forward: '{date}时钟拨快{time}',
  back: '{date}时钟拨慢{time}',
} satisfies Record<keyof typeof en, string>
