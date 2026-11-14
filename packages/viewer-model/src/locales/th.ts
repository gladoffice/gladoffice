// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: 'โมเดล 3D',
  editIn3d: 'แก้ไขในโปรแกรมแก้ไข 3D',
  resetView: 'รีเซ็ตมุมมอง',
  wireframe: 'โครงลวด',
  grid: 'เส้นตาราง',
  axes: 'แกน',
  size: 'ขนาด {x} × {y} × {z}',
  triangles: 'สามเหลี่ยม: {count}',
  vertices: 'จุดยอด: {count}',
  missing: 'ไม่ได้โหลด อยู่นอกไฟล์นี้: {names}',
  errorOutside: 'โมเดลนี้ต้องใช้ไฟล์ที่ไม่ได้อยู่ในตัวมัน: {names}',
  errorDecoder: 'ไม่สามารถโหลดตัวถอดรหัส {names} ได้',
  errorUnreadable: 'ไม่สามารถอ่านโมเดลนี้ได้',
  errorWebgl: 'เบราว์เซอร์นี้ไม่สามารถแสดงโมเดล 3D ได้ (ไม่มี WebGL)',
  saveFailed: 'ไม่สามารถบันทึกโมเดลนี้ในรูปแบบนี้ได้',
} satisfies Record<keyof typeof en, string>
