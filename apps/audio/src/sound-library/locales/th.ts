// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'คลังเอฟเฟกต์เสียง',
  categories: 'หมวดหมู่',
  all: 'ทั้งหมด',
  search: 'ค้นหาเสียง',
  clear: 'ล้าง',
  count: '{count, plural, other {# เสียง}}',
  empty: 'ไม่พบเสียงที่ตรงกัน',
  play: 'เล่น {name}',
  stop: 'หยุด {name}',
  category_interface: 'อินเทอร์เฟซ',
  category_transitions: 'การเปลี่ยนฉาก',
  category_nature: 'ธรรมชาติ',
  category_objects: 'สิ่งของ',
  category_people: 'ผู้คน',
  category_music: 'ดนตรี',
  category_cartoon: 'การ์ตูน',
  category_ambience: 'เสียงบรรยากาศ',
} satisfies Record<keyof typeof en, string>
