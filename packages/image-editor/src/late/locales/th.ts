// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'หมุนตามมุมที่ระบุ',
  rotateAngleField: 'มุม',
  rotateAngleHint: 'ค่าบวกจะหมุนตามเข็มนาฬิกา ค่าลบจะหมุนทวนเข็มนาฬิกา',
  transform: 'แปลงภาพ',
  adjustments: 'การปรับแต่ง',
  imageRotation: 'การหมุนรูปภาพ',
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
  aiFill: 'AI',
  aiFillHint: 'ลบวัตถุหรือตำหนิด้วยโมเดล AI ระบบจะดาวน์โหลดโมเดลเมื่อใช้งานครั้งแรก (ประมาณ 14 MB)',
  aiFillHintInApp: 'ลบวัตถุหรือตำหนิด้วยโมเดล AI',
  searchCommands: 'ค้นหาคำสั่ง',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
