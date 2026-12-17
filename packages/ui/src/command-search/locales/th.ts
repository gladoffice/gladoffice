// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'ค้นหาคำสั่ง',
  placeholder: 'ค้นหาคำสั่ง',
  results: 'คำสั่ง',
  noResults: 'ไม่พบผลลัพธ์',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'ปุ่มลัด: {key}',
  contextMenu: 'ในเมนูคลิกขวา',
  unavailable: 'ยังใช้ในส่วนนี้ไม่ได้',
  runCommand: 'เรียกใช้คำสั่ง',
  quickAccess: 'เข้าถึงด่วน',
  saveAsType: 'บันทึกเป็น {format}',
  topBar: 'แถบด้านบน',
} satisfies Record<keyof typeof en, string>
