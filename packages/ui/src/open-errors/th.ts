// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'ไฟล์นี้ป้องกันด้วยรหัสผ่าน โปรดบันทึกแบบไม่มีรหัสผ่านใน Office ก่อน แล้วจึงเปิดที่นี่',
  converterOffline:
    'รูปแบบนี้ต้องใช้ตัวแปลงเอกสาร ซึ่งยังไม่มีในอุปกรณ์นี้ เชื่อมต่ออินเทอร์เน็ตหนึ่งครั้งเพื่อดาวน์โหลด แล้วลองอีกครั้ง',
  encryptionUnsupported:
    'ไฟล์นี้ใช้การเข้ารหัสที่ GladOffice เปิดไม่ได้ โปรดบันทึกแบบไม่มีรหัสผ่านใน Office ก่อน',
  encryptedDamaged: 'ไฟล์ที่ป้องกันด้วยรหัสผ่านนี้เสียหาย',
  savedWithoutPassword:
    'บันทึกไฟล์ {format} โดยไม่มีรหัสผ่านแล้ว: มีเพียงไฟล์ Word, Excel และ PowerPoint เท่านั้นที่เก็บรหัสผ่านไว้ได้',
  textInPdfPicture:
    'การค้นหาและการคัดลอกจะไม่พบข้อความนี้ใน PDF เนื่องจากเป็นส่วนหนึ่งของรูปภาพของหน้า: {texts}',
} satisfies Record<keyof typeof en, string>
