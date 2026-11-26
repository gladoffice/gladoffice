// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'ไม่สามารถอ่านสูตรนี้ได้ ตรวจสอบโค้ด LaTeX',
  unknownCommand: 'ไม่รู้จักคำสั่ง “{name}” ที่อักขระตำแหน่ง {n}',
  unknownEnvironment: 'ไม่รู้จักสภาพแวดล้อม “{name}” ที่อักขระตำแหน่ง {n}',
  missingClose: 'ไม่มีเครื่องหมายปิดสำหรับ “{name}” ที่อักขระตำแหน่ง {n}',
  unmatchedClose: 'ไม่มีเครื่องหมายเปิดที่ตรงกับ “{name}” ที่อักขระตำแหน่ง {n}',
  missingArgument: '“{name}” ที่อักขระตำแหน่ง {n} ต้องมีอาร์กิวเมนต์',
  missingEnd: 'สภาพแวดล้อม “{name}” ที่อักขระตำแหน่ง {n} ไม่มีคำสั่งจบ',
  badDelimiter: 'ใช้ “{name}” ที่อักขระตำแหน่ง {n} เป็นวงเล็บไม่ได้',
  unexpected: 'พบ “{name}” โดยไม่คาดคิดที่อักขระตำแหน่ง {n}',
} satisfies Record<keyof typeof en, string>
