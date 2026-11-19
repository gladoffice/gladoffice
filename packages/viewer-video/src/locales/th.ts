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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'ไม่สามารถบันทึกวิดีโอนี้ในรูปแบบนี้ได้',
  noSound: 'เบราว์เซอร์นี้ไม่สามารถเข้ารหัสเสียงสำหรับ {format} ได้ วิดีโอที่บันทึกจะไม่มีเสียง',
  scaledDown:
    'เบราว์เซอร์นี้ไม่สามารถเข้ารหัส {format} ที่ขนาดวิดีโอนี้ได้ จึงบันทึกที่ {width} × {height}',
} satisfies Record<keyof typeof en, string>
