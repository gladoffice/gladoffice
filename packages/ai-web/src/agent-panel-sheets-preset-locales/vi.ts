// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/vi.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Kiểm tra bằng AI',
    prompt:
      'Kiểm tra các sự cố trong trang tính này: 1) lỗi công thức (#REF!, #DIV/0!, v.v.), dải ô không bao gồm toàn bộ dữ liệu, hàng tổng cộng bị thiếu cột; 2) số và văn bản lẫn lộn trong một cột, định dạng ngày tháng không nhất quán, các giá trị ngoại lệ rõ ràng và các hàng trùng lặp; 3) tổng không khớp với các hàng chi tiết, cột phần trăm không có tổng bằng 100%. Liệt kê các vấn đề tìm thấy và đề xuất cách khắc phục',
  },
  'sheets.analyze': {
    label: 'Phân tích bằng AI',
    prompt:
      'Phân tích dữ liệu trong trang tính này và tóm tắt các phát hiện chính, xu hướng và điểm bất thường',
  },
  'sheets.translate': {
    label: 'Dịch',
    prompt:
      'Dịch văn bản trong vùng đã chọn sang {language} và ghi lại bản dịch vào chính các ô đó.',
  },
} satisfies AgentPanelSheetsPresetStrings
