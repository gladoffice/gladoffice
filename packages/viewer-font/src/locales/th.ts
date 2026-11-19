// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'มุมมองแบบอักษร',
  info: 'ข้อมูล',
  sample: 'ตัวอย่าง',
  glyphs: 'กลิฟ',
  family: 'ตระกูล',
  style: 'สไตล์',
  version: 'เวอร์ชัน',
  designer: 'ผู้ออกแบบ',
  license: 'ใบอนุญาต',
  glyphCount: 'กลิฟ',
  unitsPerEm: 'หน่วยต่อ em',
  scripts: 'ระบบการเขียน',
  axes: 'แกนตัวแปร',
  sampleText: 'ข้อความตัวอย่าง',
  sampleDefault: 'เป็นมนุษย์สุดประเสริฐเลิศคุณค่า กว่าบรรดาฝูงสัตว์เดรัจฉาน',
  noGlyphs: 'แบบอักษรนี้ไม่มีอักขระใดเลย',
  copied: 'คัดลอก {char} แล้ว',
  unknown: 'ไฟล์นี้ไม่ใช่แบบอักษรที่ GladOffice อ่านได้',
  corrupt: 'แบบอักษรเสียหายและไม่สามารถอ่านได้',
} satisfies Record<keyof typeof en, string>
