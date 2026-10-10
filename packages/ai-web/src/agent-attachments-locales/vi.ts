// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Không thể đính kèm loại tệp này. Hãy đính kèm tệp văn bản, Word, Excel, PowerPoint hoặc PDF.',
  needsOcr: 'Bật nhận dạng văn bản (OCR) để đính kèm hình ảnh.',
  fileTooLarge: 'Tệp này quá lớn để đính kèm.',
  totalTooLarge: 'Tổng dung lượng các tệp đính kèm quá lớn. Hãy xóa bớt một tệp rồi thử lại.',
  tooMany: 'Đã đính kèm quá nhiều tệp. Hãy xóa bớt một tệp rồi thử lại.',
  unavailable: 'Hiện chưa thể dùng tệp đính kèm.',
  ocrToggle: 'Nhận dạng văn bản trong hình ảnh và trang đã quét (OCR, trên thiết bị này)',
} satisfies AgentAttachmentStrings
