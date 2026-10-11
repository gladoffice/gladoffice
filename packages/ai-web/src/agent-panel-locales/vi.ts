// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Trợ lý AI',
  close: 'Đóng bảng AI',
  conversation: 'Cuộc trò chuyện',
  you: 'Bạn',
  assistant: 'Trợ lý',
  empty: 'Đặt câu hỏi hoặc mô tả thay đổi cần thực hiện trong tài liệu này.',
  prompt: 'Tin nhắn của bạn',
  placeholder: 'Bạn muốn làm gì?',
  send: 'Gửi',
  stop: 'Dừng',
  preparing: 'Đang chuẩn bị yêu cầu của bạn…',
  running: 'Đang làm việc…',
  stopping: 'Đang dừng và kiểm tra các thay đổi đã hoàn tất…',
  indeterminate: 'Chưa xác định được trạng thái thay đổi. Hãy kiểm tra trước khi tiếp tục.',
  disposed: 'Phiên tài liệu này đã đóng.',
  reconcile: 'Kiểm tra trạng thái thay đổi',
  attach: 'Đính kèm tệp',
  attaching: 'Đang chuẩn bị tệp đính kèm…',
  attachments: 'Tệp đính kèm',
  removeAttachment: 'Gỡ {name}',
  selection: 'Ngữ cảnh đã chọn',
  clearSelection: 'Xóa ngữ cảnh đã chọn',
  queue: 'Hàng đợi vùng chọn',
  useSelection: 'Dùng {name}',
  removeSelection: 'Gỡ vùng chọn {name} khỏi hàng đợi',
  presets: 'Lời nhắc gợi ý',
  restorePrompt: 'Dùng lời nhắc gần nhất',
  changes: 'Thay đổi',
  changeCount: 'Thay đổi: {count}',
  undoTool: 'Hoàn tác thay đổi',
  undoRun: 'Hoàn tác lần chạy',
  undoPending: 'Đang hoàn tác…',
  undone: 'Đã hoàn tác',
  undoConflict: 'Các thay đổi này chồng lấn với công việc về sau. Không có gì được hoàn tác.',
  undoExpired: 'Không thể hoàn tác các thay đổi này nữa.',
  undoIndeterminate: 'Chưa xác định được trạng thái hoàn tác. Hãy kiểm tra trước khi tiếp tục.',
  undoTailOnly: 'Chỉ có thể hoàn tác khi đây vẫn là những chỉnh sửa mới nhất.',
  requestFailed: 'Không thể hoàn tất yêu cầu. Bản nháp chưa gửi của bạn vẫn được giữ lại.',
  attachmentFailed: 'Không thể chuẩn bị các tệp đính kèm.',
  actionFailed: 'Không thể hoàn tất thao tác.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Hãy cấu hình nhà cung cấp trong cài đặt để gửi yêu cầu mới.',
  tools: 'Hoạt động công cụ',
  toolRunning: 'Đang chạy {name}…',
  toolFailed: 'Công cụ thất bại',
  keyboardHint: 'Enter để gửi · Shift+Enter để xuống dòng · Esc để dừng',
  noSaveNote: 'Các thay đổi của AI không được lưu tự động.',
  copyReply: 'Sao chép câu trả lời',
  copied: 'Đã sao chép',
  continue: 'Tiếp tục',
  incomplete: 'Câu trả lời đã dừng trước khi hoàn tất.',
  trackRevisions: 'Theo dõi chỉnh sửa của AI dưới dạng thay đổi',
} satisfies AgentPanelStrings
