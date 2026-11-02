// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Xóa nền',
  method: 'Phương pháp',
  oneClick: 'Xóa bằng một lần nhấp',
  byColor: 'Theo màu',
  original: 'Ảnh gốc',
  result: 'Kết quả',
  firstUse: 'Tải xuống khoảng {size}, chỉ một lần',
  downloading: 'Đang tải xuống… {percent}%',
  finding: 'Đang xác định chủ thể…',
  failed: '“Xóa bằng một lần nhấp” không hoạt động trên thiết bị này. Hãy thử “Theo màu”.',
  cannotChange: 'Không thể thay đổi hình ảnh này tại đây.',
  colorToRemove: 'Màu cần xóa',
  clickColor: 'Nhấp vào màu cần xóa',
  tolerance: 'Dung sai',
  fromEdges: 'Chỉ ở nơi chạm vào các cạnh',
  apply: 'Áp dụng',
  cancel: 'Hủy',
  close: 'Đóng',
} satisfies Record<keyof typeof en, string>
