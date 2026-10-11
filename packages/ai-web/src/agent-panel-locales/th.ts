// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'ผู้ช่วย AI',
  close: 'ปิดแผง AI',
  conversation: 'การสนทนา',
  you: 'คุณ',
  assistant: 'ผู้ช่วย',
  empty: 'ถามคำถามหรืออธิบายการเปลี่ยนแปลงที่ต้องการในเอกสารนี้',
  prompt: 'ข้อความของคุณ',
  placeholder: 'คุณต้องการทำอะไร?',
  send: 'ส่ง',
  stop: 'หยุด',
  preparing: 'กำลังเตรียมคำขอของคุณ…',
  running: 'กำลังทำงาน…',
  stopping: 'กำลังหยุดและตรวจสอบการเปลี่ยนแปลงที่เสร็จแล้ว…',
  indeterminate: 'สถานะการเปลี่ยนแปลงยังไม่แน่ชัด โปรดตรวจสอบก่อนดำเนินการต่อ',
  disposed: 'เซสชันเอกสารนี้ปิดแล้ว',
  reconcile: 'ตรวจสอบสถานะการเปลี่ยนแปลง',
  attach: 'แนบไฟล์',
  attaching: 'กำลังเตรียมไฟล์แนบ…',
  attachments: 'ไฟล์แนบ',
  removeAttachment: 'นำ {name} ออก',
  selection: 'บริบทที่เลือก',
  clearSelection: 'ล้างบริบทที่เลือก',
  queue: 'คิวส่วนที่เลือก',
  useSelection: 'ใช้ {name}',
  removeSelection: 'นำส่วนที่เลือก {name} ออกจากคิว',
  presets: 'พรอมต์ที่แนะนำ',
  restorePrompt: 'ใช้พรอมต์ล่าสุด',
  changes: 'การเปลี่ยนแปลง',
  changeCount: 'การเปลี่ยนแปลง: {count}',
  undoTool: 'เลิกทำการเปลี่ยนแปลง',
  undoRun: 'เลิกทำการเปลี่ยนแปลงจากการทำงานครั้งนี้',
  undoPending: 'กำลังเลิกทำ…',
  undone: 'เลิกทำแล้ว',
  undoConflict: 'การเปลี่ยนแปลงเหล่านี้ทับซ้อนกับงานภายหลัง จึงไม่ได้เลิกทำสิ่งใด',
  undoExpired: 'ไม่สามารถเลิกทำการเปลี่ยนแปลงเหล่านี้ได้อีก',
  undoIndeterminate: 'สถานะการเลิกทำยังไม่แน่ชัด โปรดตรวจสอบก่อนดำเนินการต่อ',
  undoTailOnly: 'เลิกทำได้เฉพาะเมื่อการเปลี่ยนแปลงเหล่านี้ยังเป็นการแก้ไขล่าสุด',
  requestFailed: 'ไม่สามารถดำเนินการตามคำขอได้ ข้อความร่างที่ยังไม่ได้ส่งยังคงอยู่',
  attachmentFailed: 'ไม่สามารถเตรียมไฟล์แนบได้',
  actionFailed: 'ไม่สามารถดำเนินการได้',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'ตั้งค่าผู้ให้บริการในการตั้งค่าเพื่อส่งคำขอใหม่',
  tools: 'กิจกรรมของเครื่องมือ',
  toolRunning: 'กำลังเรียกใช้ {name}…',
  toolFailed: 'เครื่องมือทำงานล้มเหลว',
  keyboardHint: 'Enter เพื่อส่ง · Shift+Enter เพื่อขึ้นบรรทัดใหม่ · Esc เพื่อหยุด',
  noSaveNote: 'การเปลี่ยนแปลงจาก AI จะไม่ถูกบันทึกโดยอัตโนมัติ',
  copyReply: 'คัดลอกคำตอบ',
  copied: 'คัดลอกแล้ว',
  continue: 'ดำเนินการต่อ',
  incomplete: 'คำตอบหยุดก่อนที่จะเสร็จสมบูรณ์',
  trackRevisions: 'ติดตามการแก้ไขของ AI เป็นการเปลี่ยนแปลง',
} satisfies AgentPanelStrings
