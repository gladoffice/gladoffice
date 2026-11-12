// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'สมุดบันทึก',
  emptyNotebook: 'สมุดบันทึกนี้ไม่มีเซลล์',
  htmlOutput: 'ผลลัพธ์ HTML',
  notNotebook: 'ไฟล์นี้ไม่ใช่สมุดบันทึก Jupyter ที่อ่านได้',
} satisfies Record<keyof typeof en, string>
