// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'หมุนตามมุมที่ระบุ',
  rotateAngleField: 'มุม',
  rotateAngleHint: 'ค่าบวกจะหมุนตามเข็มนาฬิกา ค่าลบจะหมุนทวนเข็มนาฬิกา',
  transform: 'แปลงภาพ',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'ลากมุมเพื่อบิดภาพ กด Shift แล้วลากเพื่อปรับขนาด ลากด้านในเพื่อย้าย',
  textHint: 'พิมพ์ข้อความ แล้วกด Ctrl+Enter หรือคลิกด้านนอก',
  copyPressKeys: 'ไม่สามารถเขียนลงคลิปบอร์ดที่นี่ได้ กด {keys} แทน',
  removingBackground: 'กำลังเอาพื้นหลังออก…',
  magneticHint: 'คลิกเพื่อเริ่ม เลื่อนไปตามขอบ ดับเบิลคลิกหรือกด Enter เพื่อปิด',
  penHint: 'คลิกเพื่อเพิ่มจุด ลากเพื่อสร้างจุดที่ราบเรียบ คลิกจุดแรกเพื่อปิดพาธ',
  warpHint: 'ลากจุดเพื่อดัดรูปภาพ กด Enter เพื่อใช้ กด Esc เพื่อยกเลิก',
  sampleAllLayers: 'สุ่มตัวอย่างทุกเลเยอร์',
  swapSides: 'สลับความกว้างและความสูง',
  foregroundToTransparent: 'จากพื้นหน้าไปโปร่งใส',
  batchFailed: 'ส่งออกรูปภาพไม่ได้: {error}',
  batchProgress: '{current} จาก {total}',
} satisfies Record<keyof typeof en, string>
