// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const th = {
  aiOpenAssistant: 'เปิดผู้ช่วย AI',
  aiAskBtn: 'ถาม AI',
  aiCheckBtn: 'ตรวจสอบ AI',
  aiCheckPrompt:
    'ตรวจสอบปัญหาในชีตนี้: 1) ข้อผิดพลาดของสูตร (#REF!, #DIV/0! ฯลฯ) ช่วงอ้างอิงที่ไม่ครอบคลุมข้อมูลทั้งหมด แถวผลรวมที่ขาดบางคอลัมน์ 2) ตัวเลขปนข้อความในคอลัมน์เดียวกัน รูปแบบวันที่ไม่สอดคล้อง ค่าผิดปกติและแถวซ้ำ 3) ผลรวมไม่ตรงกับรายละเอียด คอลัมน์เปอร์เซ็นต์รวมกันไม่เท่ากับ 100% แสดงรายการปัญหาที่พบพร้อมข้อเสนอแนะในการแก้ไข',
  aiAnalyzeBtn: 'วิเคราะห์ AI',
  aiAnalyzePrompt: 'วิเคราะห์ข้อมูลในชีตนี้และสรุปข้อค้นพบ แนวโน้ม และความผิดปกติที่สำคัญ',
  aiComposerPlaceholder: 'ขอให้ AI วิเคราะห์หรือแก้ไขเวิร์กบุ๊กนี้…',
  aiSend: 'ส่ง',
  aiCancel: 'ยกเลิก',
  aiToolWorkbookContext: 'อ่านข้อมูลเวิร์กบุ๊ก',
  aiToolReadRange: 'อ่านช่วง',
  aiToolReadRangeOf: 'อ่านช่วง {range}',
  aiToolAggregate: 'สรุปสถิติช่วง',
  aiToolAggregateOf: 'สรุปสถิติช่วง {range}',
  aiToolLoadGuide: 'โหลดคู่มือ',
  aiToolLoadGuideOf: 'โหลดคู่มือ {names}',
  aiToolReadFormats: 'อ่านรูปแบบ',
  aiToolReadFormatsOf: 'อ่านรูปแบบ {range}',
  aiToolSheetFeatures: 'อ่านสถานะฟีเจอร์ของแผ่นงาน',
  aiToolReadCells: 'อ่านเซลล์',
  aiToolReadCellsCount: 'อ่านเซลล์ {count} เซลล์',
  aiToolPropose: 'สร้างตัวอย่างการเปลี่ยนแปลง',
  aiToolCreateDocument: 'สร้างไฟล์ใหม่',
  aiToolFindCells: 'ค้นหาเซลล์',
  aiToolFindCellsOf: 'ค้นหา "{query}" ({count} รายการที่ตรงกัน)',
  aiToolFindErrors: 'สแกนข้อผิดพลาดของสูตร ({count} รายการ)',
  aiToolSelectRange: 'เลือกช่วง',
  aiToolSelectRangeOf: 'เลือก {range}',
  aiToolTracePrecedents: 'ตรวจสอบเซลล์ต้นทาง',
  aiToolTracePrecedentsOf: 'เซลล์ต้นทางของ {address}',
  aiToolTraceDependents: 'ตรวจสอบเซลล์ปลายทาง',
  aiToolTraceDependentsOf: 'เซลล์ปลายทางของ {address} ({count} รายการ)',
} satisfies Record<keyof typeof zh, string>
