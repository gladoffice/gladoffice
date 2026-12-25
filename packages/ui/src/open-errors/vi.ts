// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Tệp này được bảo vệ bằng mật khẩu. Trước tiên hãy lưu tệp không có mật khẩu trong Office, rồi mở tại đây.',
  converterOffline:
    'Định dạng này cần trình chuyển đổi tài liệu, hiện chưa có trên thiết bị này. Hãy kết nối internet một lần để tải xuống, rồi thử lại.',
  encryptionUnsupported:
    'Tệp này dùng kiểu mã hóa mà GladOffice không mở được. Trước tiên hãy lưu tệp không có mật khẩu trong Office.',
  encryptedDamaged: 'Tệp được bảo vệ bằng mật khẩu này đã bị hỏng.',
  savedWithoutPassword:
    'Tệp {format} đã được lưu không có mật khẩu: chỉ tệp Word, Excel và PowerPoint mới giữ được mật khẩu.',
  textInPdfPicture:
    'Tính năng tìm kiếm và sao chép không tìm thấy văn bản này trong PDF vì nó là một phần của hình ảnh trang: {texts}',
} satisfies Record<keyof typeof en, string>
