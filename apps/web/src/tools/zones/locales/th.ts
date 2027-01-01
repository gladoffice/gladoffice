// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'วันที่',
  chooseDate: 'เลือกวันที่',
  previousMonth: 'เดือนก่อน',
  nextMonth: 'เดือนถัดไป',
  time: 'เวลาใน {city}',
  now: 'ตอนนี้',
  copy: 'คัดลอกเวลาที่เลือกของทุกเมือง',
  add: 'เพิ่มเมือง ประเทศหรือภูมิภาค',
  nothingFound: 'ไม่พบเมือง ลองค้นหาเมืองใหญ่ใกล้เคียง หรือประเทศหรือภูมิภาคนั้น',
  yourTime: 'เวลาของคุณ',
  remove: 'นำ {city} ออก',
  workingHours: 'เวลาทำงาน {from} ถึง {to}',
  everyone: 'เวลาทำงานที่ตรงกัน',
  nobody: 'ไม่มีช่วงเวลาทำงานที่ตรงกันทุกเมือง',
  forward: 'วันที่ {date} ปรับนาฬิกาไปข้างหน้า {time}',
  back: 'วันที่ {date} ปรับนาฬิกาย้อนหลัง {time}',
} satisfies Record<keyof typeof en, string>
