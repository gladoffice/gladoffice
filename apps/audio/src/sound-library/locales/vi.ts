// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Thư viện hiệu ứng âm thanh',
  categories: 'Danh mục',
  all: 'Tất cả',
  search: 'Tìm âm thanh',
  clear: 'Xóa',
  count: '{count, plural, other {# âm thanh}}',
  empty: 'Không có âm thanh nào khớp',
  play: 'Phát {name}',
  stop: 'Dừng {name}',
  category_interface: 'Giao diện',
  category_transitions: 'Chuyển cảnh',
  category_nature: 'Thiên nhiên',
  category_objects: 'Đồ vật',
  category_people: 'Người',
  category_music: 'Âm nhạc',
  category_cartoon: 'Hoạt hình',
  category_ambience: 'Âm thanh môi trường',
} satisfies Record<keyof typeof en, string>
