// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Các mục trong tệp nén',
  filter: 'Lọc',
  extract: 'Giải nén',
  extractAll: 'Giải nén tất cả',
  name: 'Tên',
  size: 'Kích thước',
  packed: 'Đã nén',
  modified: 'Đã sửa đổi',
  empty: 'Tệp nén này trống.',
  noMatch: 'Không có mục nào khớp.',
  tooLarge: 'Quá lớn để giải nén',
  extracting: 'Đang giải nén {done}/{total}…',
  extracted: '{count, plural, other {Đã giải nén # tệp.}}',
  encrypted: 'Tệp nén này đã được mã hóa và không thể mở.',
  rar: 'Không hỗ trợ tệp nén RAR.',
  unknown: 'Tệp này không phải là tệp nén mà GladOffice có thể đọc.',
  corrupt: 'Tệp nén bị hỏng và không thể đọc.',
  method: 'Mục này được nén theo cách GladOffice không thể giải nén.',
  tooLargeEntry: 'Mục này quá lớn để giải nén.',
  tooLargeArchive: 'Tệp nén này quá lớn để mở.',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
