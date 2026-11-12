// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'ภาพวาด',
  fit: 'พอดี',
  zoomIn: 'ซูมเข้า',
  zoomOut: 'ซูมออก',
  layers: 'เลเยอร์',
  lightGround: 'พื้นหลังสว่าง',
  darkGround: 'พื้นหลังมืด',
  errorTooLarge: 'ภาพวาดนี้ใหญ่เกินกว่าจะแสดงได้',
  errorUnreadable: 'ไฟล์นี้ไม่ใช่ภาพวาด DXF ที่ GladOffice อ่านได้',
  saveFailed: 'บันทึกภาพวาดนี้ในรูปแบบนี้ไม่ได้',
  pdfTextLeftOut: 'ข้อความบางส่วนใช้อักขระที่ฟอนต์ PDF เขียนไม่ได้ จึงถูกข้ามไป',
} satisfies Record<keyof typeof en, string>
