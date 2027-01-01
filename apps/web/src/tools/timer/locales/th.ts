// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'นับถอยหลัง',
  stopwatch: 'นาฬิกาจับเวลา',
  timer: 'ตัวจับเวลา',
  hours: 'ชั่วโมง',
  minutes: 'นาที',
  seconds: 'วินาที',
  start: 'เริ่ม',
  pause: 'พัก',
  goOn: 'ดำเนินต่อ',
  startOver: 'เริ่มใหม่',
  moreTime: 'เพิ่ม {time}',
  stopSound: 'ปิดเสียง',
  remove: 'ลบตัวจับเวลานี้',
  endsAt: 'สิ้นสุดเวลา {time}',
  paused: 'พักอยู่',
  over: 'หมดเวลา',
  sound: 'เสียงเมื่อหมดเวลา',
  notification: 'แจ้งเตือนเมื่อหมดเวลา',
  notificationBlocked:
    'ปิดการแจ้งเตือนของ GladOffice อยู่ คุณสามารถอนุญาตได้ในการตั้งค่าเบราว์เซอร์หรือคอมพิวเตอร์',
  fullScreen: 'เต็มจอ',
  leaveFullScreen: 'ออกจากโหมดเต็มจอ',
  stop: 'หยุด',
  lap: 'รอบ',
  laps: 'รอบที่จับเวลา',
  lapTime: 'เวลา',
  total: 'รวม',
  reset: 'รีเซ็ต',
} satisfies Record<keyof typeof en, string>
