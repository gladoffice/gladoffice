// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'เอาพื้นหลังออก',
  method: 'วิธี',
  oneClick: 'เอาออกในคลิกเดียว',
  byColor: 'ตามสี',
  original: 'ต้นฉบับ',
  result: 'ผลลัพธ์',
  firstUse: 'ดาวน์โหลดประมาณ {size} เพียงครั้งเดียว',
  downloading: 'กำลังดาวน์โหลด… {percent}%',
  finding: 'กำลังค้นหาตัวแบบ…',
  failed: '“เอาออกในคลิกเดียว” ใช้ไม่ได้บนอุปกรณ์นี้ ลองใช้ “ตามสี”',
  cannotChange: 'ไม่สามารถเปลี่ยนรูปภาพนี้ที่นี่ได้',
  colorToRemove: 'สีที่จะเอาออก',
  clickColor: 'คลิกสีที่ต้องการเอาออก',
  tolerance: 'ค่าความคลาดเคลื่อน',
  fromEdges: 'เฉพาะส่วนที่สัมผัสขอบ',
  apply: 'นำไปใช้',
  cancel: 'ยกเลิก',
  close: 'ปิด',
} satisfies Record<keyof typeof en, string>
