// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'ผู้สร้าง',
  authorName: 'ชื่อ',
  authorRole: 'บทบาท',
  addAuthor: 'เพิ่มผู้สร้าง',
  removeAuthor: 'นำออก',
  description: 'คำอธิบาย',
  language: 'ภาษา',
  languageError: 'ใช้แท็กภาษา เช่น en หรือ zh-Hans และคั่นด้วยจุลภาค',
  limitError: 'ใช้ได้ไม่เกิน 100 รายการ รายการละไม่เกิน 4,096 อักขระ',
  license: 'สิทธิ์การใช้งาน',
  licenseError: 'ใช้นิพจน์สิทธิ์การใช้งาน SPDX เช่น CC-BY-4.0 หรือ MIT OR Apache-2.0',
  licenseText: 'ข้อความสิทธิ์การใช้งาน',
  source: 'แหล่งที่มา',
  roleAuthor: 'ผู้สร้าง',
  roleComposer: 'ผู้ประพันธ์เพลง',
  roleLyricist: 'ผู้แต่งเนื้อเพลง',
  roleArranger: 'ผู้เรียบเรียงเพลง',
  roleArtist: 'ศิลปิน',
  roleEditor: 'ผู้ตรวจแก้',
  roleTranslator: 'ผู้แปล',
  roleIllustrator: 'ผู้วาดภาพประกอบ',
} satisfies Record<keyof typeof en, string>
