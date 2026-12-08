// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'ปรับให้พอดีกับความกว้าง (สูงสุด 100%)',
  regions: 'สลับระหว่างแถบด้านบนกับตัวแก้ไข',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'บันทึกทำนอง',
  humCountIn: 'เริ่มร้องหลังนับจังหวะนำ: {beats}',
  humRecording: 'กำลังบันทึก ให้ร้องหรือฮัมทำนองแนวเดียว',
  humLevel: 'ระดับสัญญาณเข้า',
  humStop: 'หยุด',
  humAnalysing: 'กำลังฟังทำนอง…',
  humSummary: 'โน้ต {notes} ตัวใน {bars} ห้องเพลง ร้องในคีย์ {key}',
  humPreview: 'โน้ตที่ได้ยินแยกตามห้องเพลง',
  humGrid: 'ตาราง',
  humEighths: 'โน้ตเขบ็ตหนึ่งชั้น',
  humSixteenths: 'โน้ตเขบ็ตสองชั้น',
  humOctave: 'ออกเทฟ',
  humOctaveDown: 'ลดหนึ่งออกเทฟ',
  humOctaveUp: 'เพิ่มหนึ่งออกเทฟ',
  humAsSung: 'ตามเสียงร้อง',
  humAsSungTooltip: 'เขียนโน้ตตามเสียงร้องโดยไม่ปรับให้ตรงกับบันไดเสียงของคีย์',
  humToKey: 'ย้ายระดับเสียงให้ตรงกับคีย์ของสกอร์ ({key})',
  humInsert: 'แทรก',
  humAgain: 'บันทึกอีกครั้ง',
  humDenied:
    'ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน ให้เปิดสิทธิ์ใช้ไมโครโฟนสำหรับเว็บไซต์นี้ในการตั้งค่าเว็บไซต์ของเบราว์เซอร์ แล้วลองอีกครั้ง',
  humNoMicrophone: 'ไม่พบไมโครโฟน ให้เชื่อมต่อไมโครโฟนแล้วลองอีกครั้ง',
  humUnsupported: 'เบราว์เซอร์นี้บันทึกเสียงจากไมโครโฟนไม่ได้',
  humNothing: 'ไม่ได้ยินทำนอง ลองร้องหรือฮัมให้ดังขึ้นเล็กน้อยทีละโน้ต',
  humFailed: 'บันทึกทำนองไม่ได้: {reason}',
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'ค่าตัวโน้ต',
  noteValuesDouble: 'เพิ่มเป็นสองเท่า',
  noteValuesHalve: 'ลดเหลือครึ่งหนึ่ง',
  noteValuesTooShort:
    'โน้ตบางตัวมีค่าที่สั้นที่สุดแล้ว (1/64) จึงลดค่าตัวโน้ตเหลือครึ่งหนึ่งไม่ได้',
  noteValuesTuplet: 'กลุ่มโน้ตแบ่งจังหวะพิเศษจะคาบเส้นกั้นห้องเพลง ให้แก้กลุ่มโน้ตนั้นก่อน',
  noteValuesRefused: 'เปลี่ยนค่าตัวโน้ตตรงนี้ไม่ได้',
} satisfies Record<keyof typeof en, string>
