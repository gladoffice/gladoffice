// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported: 'ไม่สามารถแนบไฟล์ประเภทนี้ได้ แนบไฟล์ข้อความ Word Excel PowerPoint หรือ PDF',
  needsOcr: 'เปิดการรู้จำข้อความ (OCR) เพื่อแนบรูปภาพ',
  fileTooLarge: 'ไฟล์นี้ใหญ่เกินกว่าจะแนบได้',
  totalTooLarge: 'ไฟล์ที่แนบมีขนาดรวมใหญ่เกินไป ลบออกหนึ่งไฟล์แล้วลองอีกครั้ง',
  tooMany: 'แนบไฟล์มากเกินไป ลบออกหนึ่งไฟล์แล้วลองอีกครั้ง',
  unavailable: 'ขณะนี้ไม่สามารถใช้การแนบไฟล์ได้',
  ocrToggle: 'รู้จำข้อความในรูปภาพและหน้าที่สแกน (OCR, ในอุปกรณ์นี้)',
} satisfies AgentAttachmentStrings
