// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Xoay theo góc chỉ định',
  rotateAngleField: 'Góc',
  rotateAngleHint:
    'Giá trị dương xoay theo chiều kim đồng hồ, giá trị âm xoay ngược chiều kim đồng hồ.',
  transform: 'Biến đổi',
  adjustments: 'Điều chỉnh',
  imageRotation: 'Xoay ảnh',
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
  aiFill: 'AI',
  aiFillHint:
    'Xóa vật thể hoặc khuyết điểm bằng mô hình AI. Mô hình được tải xuống ở lần dùng đầu tiên (khoảng 14 MB).',
  aiFillHintInApp: 'Xóa vật thể hoặc khuyết điểm bằng mô hình AI.',
  searchCommands: 'Tìm lệnh',
  regions: 'Chuyển giữa thanh trên cùng và trình chỉnh sửa',
  fontOnDevice: 'Trên thiết bị này',
  fontGladOffice: 'Phông chữ GladOffice',
  fontInDocument: 'Trong tài liệu này',
  fontShowAll: 'Hiện tất cả phông chữ trên thiết bị này',
  fontUnavailable: 'Không khả dụng trên thiết bị này',
  fontSearch: 'Tìm trong {count} phông chữ…',
  fontNoMatch: 'Không có phông chữ phù hợp',
} satisfies Record<keyof typeof en, string>
