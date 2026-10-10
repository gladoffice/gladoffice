// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/th.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'ตรวจสอบ AI',
    prompt:
      'ตรวจสอบปัญหาในชีตนี้: 1) ข้อผิดพลาดของสูตร (#REF!, #DIV/0! ฯลฯ) ช่วงอ้างอิงที่ไม่ครอบคลุมข้อมูลทั้งหมด แถวผลรวมที่ขาดบางคอลัมน์ 2) ตัวเลขปนข้อความในคอลัมน์เดียวกัน รูปแบบวันที่ไม่สอดคล้อง ค่าผิดปกติและแถวซ้ำ 3) ผลรวมไม่ตรงกับรายละเอียด คอลัมน์เปอร์เซ็นต์รวมกันไม่เท่ากับ 100% แสดงรายการปัญหาที่พบพร้อมข้อเสนอแนะในการแก้ไข',
  },
  'sheets.analyze': {
    label: 'วิเคราะห์ AI',
    prompt: 'วิเคราะห์ข้อมูลในชีตนี้และสรุปข้อค้นพบ แนวโน้ม และความผิดปกติที่สำคัญ',
  },
  'sheets.translate': {
    label: 'แปล',
    prompt: 'แปลข้อความในช่วงที่เลือกเป็น {language} แล้วเขียนคำแปลกลับลงเซลล์เดิม',
  },
} satisfies AgentPanelSheetsPresetStrings
