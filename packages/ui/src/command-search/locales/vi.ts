// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Tìm lệnh',
  placeholder: 'Tìm lệnh',
  results: 'Lệnh',
  noResults: 'Không có kết quả',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'Phím tắt: {key}',
  contextMenu: 'Trong menu khi nhấp chuột phải',
  unavailable: 'Hiện không dùng được ở đây',
  runCommand: 'Chạy lệnh',
  quickAccess: 'Truy cập nhanh',
  saveAsType: 'Lưu dưới dạng {format}',
  topBar: 'Thanh trên cùng',
} satisfies Record<keyof typeof en, string>
