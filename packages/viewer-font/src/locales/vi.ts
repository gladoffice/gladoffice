// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Chế độ xem phông chữ',
  info: 'Thông tin',
  sample: 'Mẫu',
  glyphs: 'Glyph',
  family: 'Họ phông',
  style: 'Kiểu',
  version: 'Phiên bản',
  designer: 'Nhà thiết kế',
  license: 'Giấy phép',
  glyphCount: 'Glyph',
  unitsPerEm: 'Đơn vị trên em',
  scripts: 'Hệ chữ viết',
  axes: 'Trục biến thiên',
  sampleText: 'Văn bản mẫu',
  sampleDefault: 'Tôi có thể ăn thủy tinh mà không hại gì',
  noGlyphs: 'Phông chữ này không có ký tự nào.',
  copied: 'Đã sao chép {char}',
  unknown: 'Tệp này không phải là phông chữ mà GladOffice có thể đọc.',
  collection: 'Không hỗ trợ bộ sưu tập phông chữ.',
  corrupt: 'Phông chữ bị hỏng và không thể đọc.',
} satisfies Record<keyof typeof en, string>
