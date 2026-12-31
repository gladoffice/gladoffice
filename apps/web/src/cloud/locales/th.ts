// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive จะเปิดในหน้าต่างแยก.',
  cloudGoOn: 'ดำเนินการต่อ',
  cloudWaiting: 'ดำเนินการต่อในหน้าต่าง Google เมื่อเสร็จแล้ว หน้าต่างจะปิดเอง.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'เปิดหน้าต่างอีกครั้ง',
  cloudWindowDone: 'เสร็จแล้ว ปิดหน้าต่างนี้ได้.',
  cloudSaveWhere: 'ต้องการบันทึกไว้ที่ไหนใน Google Drive?',
  cloudMyDrive: 'ไดรฟ์ของฉัน',
  cloudChooseFolder: 'เลือกโฟลเดอร์…',
  cloudChanged:
    '{name} ถูกแก้ไขใน Google Drive หลังจากที่เปิดที่นี่ ต้องการใช้เวอร์ชันของคุณแทนที่ไฟล์เดิม หรือบันทึกเป็นสำเนา?',
  cloudSaveCopy: 'บันทึกเป็นสำเนา',
  cloudKept: 'การเปลี่ยนแปลงของคุณยังเก็บไว้ในอุปกรณ์นี้.',
  cloudError_offline: 'เชื่อมต่อกับ Google Drive ไม่ได้ ตรวจสอบการเชื่อมต่อ.',
  'cloudError_signed-out': 'Google Drive ไม่ยอมรับการลงชื่อเข้าใช้.',
  cloudError_gone: 'ไฟล์ไม่อยู่ใน Google Drive แล้ว หรือบัญชี Google นี้เปิดไฟล์ไม่ได้.',
  cloudError_denied: 'Google Drive ไม่อนุญาตให้ดำเนินการนี้กับไฟล์หรือโฟลเดอร์.',
  cloudError_busy: 'Google Drive กำลังยุ่ง ลองอีกครั้งในอีกไม่กี่นาที.',
  cloudError_full: 'พื้นที่เก็บข้อมูลของ Google Drive นี้เต็มแล้ว.',
  'cloudError_google-format':
    'นี่คือเอกสาร Google ให้ดาวน์โหลดเป็นไฟล์ Office จาก Google Drive แล้วเปิดไฟล์นั้น.',
  'cloudError_too-large': 'เบราว์เซอร์นี้บันทึกไฟล์ที่มีขนาดเกิน 5 MB ไปยัง Google Drive ไม่ได้.',
  cloudError_unconfirmed: 'Google Drive ยังไม่ได้ยืนยันว่าได้รับไฟล์ครบถ้วน.',
  cloudError_failed: 'Google Drive แจ้งข้อผิดพลาด.',
} satisfies Record<keyof typeof en, string>
