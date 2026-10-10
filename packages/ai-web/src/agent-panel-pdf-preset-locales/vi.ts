// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Tóm tắt',
    prompt:
      'Tóm tắt vùng chọn đã ghi nhận, hoặc PDF nếu không có vùng chọn nào được ghi nhận. Chỉ đọc thêm trang khi phạm vi cho phép. Giữ nguyên PDF.',
  },
  'pdf.key-points': {
    label: 'Ý chính',
    prompt:
      'Liệt kê các ý chính trong vùng chọn đã ghi nhận, hoặc PDF nếu không có vùng chọn nào được ghi nhận. Giữ nguyên PDF.',
  },
  'pdf.review-summary': {
    label: 'Tóm tắt nội dung xem lại',
    prompt:
      'Tóm tắt các vấn đề, câu hỏi và việc cần theo dõi trong vùng chọn đã ghi nhận. Nếu không có vùng chọn, hãy đọc PDF và các nhận xét khi xem lại của tài liệu. Giữ nguyên PDF.',
  },
  'pdf.process-notes': {
    label: 'Xử lý nhận xét',
    prompt:
      'Đọc các nhận xét khi xem lại PDF trong phạm vi hiện tại và đề xuất các hành động tiếp theo. Hỏi trước khi áp dụng các thay đổi cho tài liệu mà người dùng chưa yêu cầu.',
  },
  'pdf.fill-form': {
    label: 'Điền biểu mẫu',
    prompt:
      'Kiểm tra các trường biểu mẫu có thể chỉnh sửa. Hỏi về những câu trả lời còn thiếu; tuyệt đối không tự bịa thông tin cá nhân. Chỉ điền các giá trị do người dùng cung cấp rõ ràng. Tuyệt đối không ký, lưu hay xuất.',
  },
  'pdf.explain': {
    label: 'Giải thích vùng chọn',
    prompt: 'Chỉ giải thích văn bản được chọn đã ghi nhận. Giữ nguyên PDF.',
  },
  'pdf.translate': {
    label: 'Dịch vùng chọn',
    prompt:
      'Chỉ dịch văn bản được chọn đã ghi nhận sang ngôn ngữ người dùng yêu cầu. Hỏi ngôn ngữ đích nếu chưa được nêu. Trình bày bản dịch trong cuộc trò chuyện và giữ nguyên PDF trừ khi người dùng yêu cầu rõ ràng việc thay thế văn bản.',
  },
  'pdf.rewrite': {
    label: 'Viết lại vùng chọn',
    prompt:
      'Làm cho văn bản được chọn đã ghi nhận rõ ràng hơn mà không bịa ra dữ kiện hay thay đổi ý nghĩa. Chỉ áp dụng bản viết lại trong vùng chọn đã ghi nhận đó bằng công cụ thay thế vùng chọn. Tuyệt đối không lưu hay xuất.',
  },
  'pdf.redact': {
    label: 'Che giấu vùng chọn',
    prompt:
      'Chỉ áp dụng che giấu bằng cách thực sự xóa nội dung đối với văn bản được chọn đã ghi nhận, bằng công cụ che giấu vùng chọn. Không che giấu bất kỳ nội dung nào khác. Tuyệt đối không lưu hay xuất. Nêu rõ rằng chỉ có thể hoàn tác thao tác này khi nó vẫn là chỉnh sửa mới nhất.',
  },
} satisfies AgentPanelPdfPresetStrings
