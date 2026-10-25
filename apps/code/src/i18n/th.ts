// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'ตัดบรรทัดอัตโนมัติ',
  preview: 'ตัวอย่าง',
  find: 'ค้นหา',
  syntax: 'ไวยากรณ์',
  plainText: 'ข้อความธรรมดา',
  position: 'บรรทัด {line}, คอลัมน์ {col}',
  print: 'พิมพ์…',
  exportWord: 'ส่งออกเป็น Word…',
  checkSpelling: 'ตรวจการสะกด',
  outline: 'เค้าร่าง',
  noHeadings: 'ยังไม่มีหัวเรื่อง',
  diagram: 'แผนภาพ',
  previewOf: 'ตัวอย่างของ {name}',
  remoteNotLoaded: 'ในการแสดงตัวอย่างนี้จะไม่โหลดเนื้อหาจากเว็บไซต์อื่น',
  editorLabel: 'ข้อความของ {name}',
  notText: '“{name}” ไม่ใช่ไฟล์ข้อความแบบ UTF-8 หรือ UTF-16 จึงแก้ไขที่นี่ไม่ได้',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
