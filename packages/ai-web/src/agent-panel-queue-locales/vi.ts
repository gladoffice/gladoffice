// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Các chỉnh sửa đang chờ',
  count: '{count} / {max}',
  locate: 'Tìm đoạn văn',
  edit: 'Sửa chỉ dẫn',
  instruction: 'Chỉ dẫn',
  discard: 'Hủy chỉnh sửa trong hàng đợi',
  clear: 'Xóa hàng đợi',
  confirmClear: 'Hủy tất cả chỉnh sửa trong hàng đợi? Số lượng: {count}',
  send: 'Gửi chỉnh sửa trong hàng đợi',
  orphan: 'Đoạn văn gốc không còn khả dụng.',
  unavailable: 'Không thể chuẩn bị các chỉnh sửa trong hàng đợi. Hãy kiểm tra hàng đợi và thử lại.',
  fold: 'Hiện hoặc ẩn các chỉnh sửa trong hàng đợi',
} satisfies AgentPanelQueueStrings
