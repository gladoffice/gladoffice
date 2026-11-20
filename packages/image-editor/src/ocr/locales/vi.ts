// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Nhận dạng văn bản (OCR)',
  ocrTitle: 'Nhận dạng văn bản',
  ocrLanguage: 'Ngôn ngữ',
  ocrArea: 'Vùng',
  ocrAreaSelection: 'Vùng đã chọn',
  ocrAreaWhole: 'Toàn bộ ảnh',
  ocrRecognise: 'Nhận dạng',
  ocrRecognising: 'Đang nhận dạng văn bản… {percent}',
  ocrResult: 'Văn bản nhận dạng được',
  ocrNothing: 'Không tìm thấy văn bản.',
  ocrFailed: 'Không thể nhận dạng văn bản. Kiểm tra kết nối rồi thử lại.',
  ocrCopied: 'Đã sao chép',
  ocrAddLayers: 'Thêm dưới dạng lớp văn bản',
} satisfies Record<keyof typeof en, string>
