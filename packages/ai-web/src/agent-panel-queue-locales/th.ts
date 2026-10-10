// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'การแก้ไขที่รอส่ง',
  count: '{count} / {max}',
  locate: 'ไปยังตำแหน่งข้อความ',
  edit: 'แก้ไขคำสั่ง',
  instruction: 'คำสั่ง',
  discard: 'ทิ้งการแก้ไขในคิว',
  clear: 'ล้างคิว',
  confirmClear: 'ทิ้งการแก้ไขทั้งหมดในคิวหรือไม่? จำนวน: {count}',
  send: 'ส่งการแก้ไขในคิว',
  orphan: 'ข้อความต้นฉบับไม่พร้อมใช้งานอีกแล้ว',
  unavailable: 'ไม่สามารถเตรียมการแก้ไขในคิวได้ โปรดตรวจสอบคิวแล้วลองอีกครั้ง',
  fold: 'แสดงหรือซ่อนการแก้ไขในคิว',
} satisfies AgentPanelQueueStrings
