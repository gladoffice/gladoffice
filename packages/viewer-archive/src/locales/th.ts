// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'รายการในไฟล์เก็บถาวร',
  filter: 'กรอง',
  extract: 'แยกไฟล์',
  extractAll: 'แยกทั้งหมด',
  name: 'ชื่อ',
  size: 'ขนาด',
  packed: 'ขนาดที่บีบอัด',
  modified: 'แก้ไขเมื่อ',
  empty: 'ไฟล์เก็บถาวรนี้ว่างเปล่า',
  noMatch: 'ไม่มีรายการที่ตรงกัน',
  tooLarge: 'ใหญ่เกินกว่าจะแตกไฟล์',
  extracting: 'กำลังแยกไฟล์ {done} จาก {total}…',
  extracted: '{count, plural, other {แยกไฟล์แล้ว # ไฟล์}}',
  encrypted: 'ไฟล์เก็บถาวรนี้ถูกเข้ารหัสและไม่สามารถเปิดได้',
  rar: 'ไม่รองรับไฟล์เก็บถาวร RAR',
  unknown: 'ไฟล์นี้ไม่ใช่ไฟล์เก็บถาวรที่ GladOffice อ่านได้',
  corrupt: 'ไฟล์เก็บถาวรเสียหายและไม่สามารถอ่านได้',
  method: 'รายการนี้ถูกบีบอัดด้วยวิธีที่ GladOffice ไม่สามารถแตกไฟล์ได้',
  tooLargeEntry: 'รายการนี้ใหญ่เกินกว่าจะแตกไฟล์',
  tooLargeArchive: 'ไฟล์เก็บถาวรนี้ใหญ่เกินกว่าจะเปิด',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
