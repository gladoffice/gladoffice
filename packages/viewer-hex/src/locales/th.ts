// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'เปิดรูปแบบนี้ไม่ได้ แสดงเป็นเลขฐานสิบหก',
  size: 'ขนาด: {size}',
  type: 'ชนิด: {type}',
  unknown: 'ไม่ทราบ',
  dump: 'ดัมพ์เลขฐานสิบหก',
} satisfies Record<keyof typeof en, string>
