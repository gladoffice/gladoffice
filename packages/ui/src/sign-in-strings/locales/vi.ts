// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Đăng nhập bằng {service}',
  useToken: 'Dùng token truy cập thay thế',
  signedInAs: 'Đã đăng nhập bằng {name}',
  signedIn: 'Đã đăng nhập',
  signOut: 'Đăng xuất',
  enterCode: 'Nhập mã này tại GitHub:',
  copy: 'Sao chép',
  copied: 'Đã sao chép',
  openService: 'Mở {service}',
  waiting: 'Đang chờ {service}…',
  cancel: 'Hủy',
  goBack: 'Quay lại GladOffice. Bạn có thể đóng trang này.',
  session:
    'Không dùng được chuỗi khóa hệ thống: phiên đăng nhập chỉ được giữ đến khi bạn đóng GladOffice.',
  failedDenied: 'Yêu cầu đăng nhập đã bị từ chối.',
  failedExpired: 'Đã hết thời gian đăng nhập. Hãy thử lại.',
  failedPort:
    'Một chương trình khác trên máy tính này chặn việc đăng nhập. Hãy đóng nó, hoặc dùng token truy cập.',
  failedOffline: 'Không thể kết nối với {service}. Kiểm tra kết nối của bạn.',
  failedBusy: '{service} đang bận. Hãy thử lại sau.',
  failed: 'Đăng nhập không thành công: {error}',
  signedOut: 'Phiên đăng nhập của bạn đã kết thúc. Hãy đăng nhập lại.',
  repository: 'Kho lưu trữ',
  chooseRepository: 'Chọn một kho lưu trữ',
  loading: 'Đang tải…',
  createRepository: 'Tạo kho lưu trữ',
  allowRepository: 'Cho phép GladOffice dùng một kho lưu trữ',
  noRepository:
    'GladOffice chưa được phép dùng kho lưu trữ nào. Hãy chọn một kho tại GitHub, hoặc tạo một kho trước.',
  repositoryRefused:
    'GladOffice không được phép ghi vào kho lưu trữ này. Hãy chọn kho đó bằng “Cho phép GladOffice dùng một kho lưu trữ”.',
  account: 'Tài khoản',
  chooseAccount: 'Chọn một tài khoản',
  accountRefused:
    'Cloudflare không cho phép thao tác này. Hãy đăng xuất, rồi đăng nhập đúng tài khoản.',
  tokenPage: 'Mở trang token tại GitHub',
  tokenRepository: 'Chọn kho lưu trữ ở đó rồi tạo token.',
  tokenPaste: 'Dán token vào đây.',
  importSteps: 'Ở đó, chọn GitHub và {repository}, rồi bấm Save and Deploy.',
} satisfies Record<keyof typeof en, string>
