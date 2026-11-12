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
  saveFailed: 'ไม่สามารถบันทึกวิดีโอนี้ในรูปแบบนี้ได้',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
