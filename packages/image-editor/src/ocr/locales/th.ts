// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'ดึงข้อความ (OCR)',
  ocrTitle: 'ดึงข้อความ',
  ocrLanguage: 'ภาษา',
  ocrArea: 'พื้นที่',
  ocrAreaSelection: 'พื้นที่ที่เลือก',
  ocrAreaWhole: 'ทั้งภาพ',
  ocrRecognise: 'ดึงข้อความ',
  ocrRecognising: 'กำลังดึงข้อความ… {percent}',
  ocrResult: 'ข้อความที่ดึงได้',
  ocrNothing: 'ไม่พบข้อความ',
  ocrFailed: 'ดึงข้อความไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง',
  ocrCopied: 'คัดลอกแล้ว',
  ocrAddLayers: 'เพิ่มเป็นเลเยอร์ข้อความ',
} satisfies Record<keyof typeof en, string>
