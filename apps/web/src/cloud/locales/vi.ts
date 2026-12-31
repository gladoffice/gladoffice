// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive sẽ mở trong một cửa sổ riêng.',
  cloudGoOn: 'Tiếp tục',
  cloudWaiting: 'Hãy tiếp tục trong cửa sổ Google. Khi bạn hoàn tất, cửa sổ sẽ tự đóng.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Mở lại cửa sổ',
  cloudWindowDone: 'Đã xong. Bạn có thể đóng cửa sổ này.',
  cloudSaveWhere: 'Bạn muốn lưu vào đâu trong Google Drive?',
  cloudMyDrive: 'Drive của tôi',
  cloudChooseFolder: 'Chọn thư mục…',
  cloudChanged:
    '{name} đã thay đổi trên Google Drive kể từ khi bạn mở ở đây. Bạn muốn thay bằng phiên bản của mình hay lưu phiên bản đó thành bản sao?',
  cloudSaveCopy: 'Lưu thành bản sao',
  cloudKept: 'Các thay đổi của bạn được giữ trên thiết bị này.',
  cloudError_offline: 'Không thể kết nối với Google Drive. Hãy kiểm tra kết nối.',
  'cloudError_signed-out': 'Google Drive từ chối yêu cầu đăng nhập.',
  cloudError_gone: 'Tệp không còn trên Google Drive hoặc tài khoản Google này không thể mở tệp.',
  cloudError_denied: 'Google Drive không cho phép thực hiện thao tác này với tệp hoặc thư mục.',
  cloudError_busy: 'Google Drive đang bận. Hãy thử lại sau vài phút.',
  cloudError_full: 'Google Drive này đã hết dung lượng.',
  'cloudError_google-format':
    'Đây là tài liệu Google. Hãy tải tài liệu xuống từ Google Drive dưới dạng tệp Office rồi mở tệp đã tải.',
  'cloudError_too-large': 'Trình duyệt này không thể lưu tệp trên 5 MB vào Google Drive.',
  cloudError_unconfirmed: 'Google Drive chưa xác nhận đã nhận toàn bộ tệp.',
  cloudError_failed: 'Google Drive trả về lỗi.',
} satisfies Record<keyof typeof en, string>
