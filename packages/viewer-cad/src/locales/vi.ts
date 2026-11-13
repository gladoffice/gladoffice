// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Bản vẽ',
  fit: 'Vừa khít',
  zoomIn: 'Phóng to',
  zoomOut: 'Thu nhỏ',
  layers: 'Lớp',
  lightGround: 'Nền sáng',
  darkGround: 'Nền tối',
  errorTooLarge: 'Bản vẽ này quá lớn để hiển thị',
  errorUnreadable: 'Tệp này không phải là bản vẽ DXF mà GladOffice có thể đọc',
  saveFailed: 'Không thể lưu bản vẽ này ở định dạng này',
  pdfTextLeftOut: 'Một số văn bản dùng ký tự mà phông chữ PDF không thể ghi, nên đã bị bỏ qua',
} satisfies Record<keyof typeof en, string>
