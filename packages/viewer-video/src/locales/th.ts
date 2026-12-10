// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'วิดีโอ',
  play: 'เล่น',
  pause: 'หยุดชั่วคราว',
  frameBack: 'เฟรมก่อนหน้า',
  frameForward: 'เฟรมถัดไป',
  position: 'ตำแหน่ง',
  speed: 'ความเร็ว',
  volume: 'ระดับเสียง',
  mute: 'ปิดเสียง',
  unmute: 'เปิดเสียง',
  fullScreen: 'เต็มหน้าจอ',
  exitFullScreen: 'ออกจากโหมดเต็มหน้าจอ',
  markStart: 'ตั้งจุดเริ่มต้น',
  markEnd: 'ตั้งจุดสิ้นสุด',
  clearPart: 'ล้างช่วงที่เลือก',
  part: 'ช่วง {start} – {end}',
  saveFrame: 'บันทึกเฟรมเป็น PNG',
  editFrame: 'แก้ไขเฟรมในรูปภาพ',
  cannotPlay: 'เบราว์เซอร์นี้ไม่สามารถเล่นวิดีโอนี้ได้',
  damaged: 'ไฟล์นี้อาจเสียหายหรือไม่ใช่ไฟล์วิดีโอ',
  noPicture: 'เบราว์เซอร์นี้แสดงภาพวิดีโอไม่ได้ แต่ยังได้ยินเสียงอยู่',
  noPictureSilent: 'เบราว์เซอร์นี้แสดงภาพวิดีโอไม่ได้',
  saveFailed: 'ไม่สามารถบันทึกวิดีโอนี้ในรูปแบบนี้ได้',
  noSound: 'เบราว์เซอร์นี้ไม่สามารถเข้ารหัสเสียงสำหรับ {format} ได้ วิดีโอที่บันทึกจะไม่มีเสียง',
  scaledDown:
    'เบราว์เซอร์นี้ไม่สามารถเข้ารหัส {format} ที่ขนาดวิดีโอนี้ได้ จึงบันทึกที่ {width} × {height}',
  // English until translated
  opusSound:
    'เสียงใช้ Opus เพราะเบราว์เซอร์นี้เข้ารหัส AAC ไม่ได้ เครื่องเล่นและแอปบางตัวจึงอาจเล่นเสียงไม่ได้',
  installAdvice:
    'หากต้องการเพิ่มการรองรับ MP4 (H.264 และ AAC) ให้เรียกใช้ {command} ในเทอร์มินัล แล้วเริ่ม GladOffice ใหม่',
  installAdviceGeneric:
    'หากต้องการเพิ่มการรองรับ MP4 (H.264 และ AAC) ให้ติดตั้งชุดปลั๊กอิน GStreamer Bad ของลินุกซ์ดิสทริบิวชันที่ใช้อยู่ แล้วเริ่ม GladOffice ใหม่',
} satisfies Record<keyof typeof en, string>
