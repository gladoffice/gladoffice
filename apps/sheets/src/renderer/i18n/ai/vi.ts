// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const vi = {
  aiOpenAssistant: 'Mở trợ lý AI',
  aiAskBtn: 'Hỏi AI',
  aiCheckBtn: 'Kiểm tra bằng AI',
  aiCheckPrompt:
    'Kiểm tra các sự cố trong trang tính này: 1) lỗi công thức (#REF!, #DIV/0!, v.v.), dải ô không bao gồm toàn bộ dữ liệu, hàng tổng cộng bị thiếu cột; 2) số và văn bản lẫn lộn trong một cột, định dạng ngày tháng không nhất quán, các giá trị ngoại lệ rõ ràng và các hàng trùng lặp; 3) tổng không khớp với các hàng chi tiết, cột phần trăm không có tổng bằng 100%. Liệt kê các vấn đề tìm thấy và đề xuất cách khắc phục',
  aiAnalyzeBtn: 'Phân tích bằng AI',
  aiAnalyzePrompt:
    'Phân tích dữ liệu trong trang tính này và tóm tắt các phát hiện chính, xu hướng và điểm bất thường',
  aiComposerPlaceholder: 'Yêu cầu AI phân tích hoặc cập nhật sổ làm việc này…',
  aiSend: 'Gửi',
  aiCancel: 'Hủy',
  aiToolWorkbookContext: 'Đọc thông tin sổ làm việc',
  aiToolReadRange: 'Đọc dải ô',
  aiToolReadRangeOf: 'Đọc dải ô {range}',
  aiToolAggregate: 'Tổng hợp dải ô',
  aiToolAggregateOf: 'Tổng hợp dải ô {range}',
  aiToolLoadGuide: 'Tải hướng dẫn',
  aiToolLoadGuideOf: 'Tải hướng dẫn {names}',
  aiToolReadFormats: 'Đọc định dạng',
  aiToolReadFormatsOf: 'Đọc định dạng {range}',
  aiToolSheetFeatures: 'Đọc trạng thái tính năng trang tính',
  aiToolReadCells: 'Đọc các ô',
  aiToolReadCellsCount: 'Đọc {count} ô',
  aiToolPropose: 'Tạo kế hoạch thay đổi',
  aiToolCreateDocument: 'Tạo tệp mới',
  aiToolCreatedDocument: 'Đã tạo {name}',
  aiToolFindCells: 'Tìm ô',
  aiToolFindCellsOf: 'Đã tìm thấy "{query}" ({count} kết quả khớp)',
  aiToolFindErrors: 'Đã quét tìm lỗi công thức (tìm thấy {count} lỗi)',
  aiToolSelectRange: 'Chọn dải ô',
  aiToolSelectRangeOf: 'Đã chọn {range}',
  aiToolTracePrecedents: 'Theo dõi ô tiền đề',
  aiToolTracePrecedentsOf: 'Đã theo dõi ô tiền đề của {address}',
  aiToolTraceDependents: 'Theo dõi ô phụ thuộc',
  aiToolTraceDependentsOf: 'Đã theo dõi ô phụ thuộc của {address} ({count})',
} satisfies Record<keyof typeof zh, string>
