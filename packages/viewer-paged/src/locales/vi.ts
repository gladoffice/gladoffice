// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Các trang của tài liệu',
  pageLabel: 'Trang {page}',
  previousPage: 'Trang trước',
  nextPage: 'Trang sau',
  pageNumber: 'Số trang',
  pageCount: '/ {count}',
  zoomOut: 'Thu nhỏ',
  zoomIn: 'Phóng to',
  fitWidth: 'Vừa chiều rộng',
  pageFailed: 'Không thể vẽ trang này',
  notPaged: 'Tệp này không phải là tài liệu DjVu hoặc XPS có thể đọc được',
  djvuIndirect: 'Tệp DjVu này lưu các trang của nó trong những tệp khác',
  xpsProtected: 'Tài liệu XPS này được bảo vệ và không thể mở',
  pdfNoText: 'PDF chứa hình ảnh của các trang; không thể chọn văn bản của nó',
} satisfies Record<keyof typeof en, string>
