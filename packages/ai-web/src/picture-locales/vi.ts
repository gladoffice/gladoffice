// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Tạo ảnh',
  fillTitle: 'Lấp đầy tạo sinh',
  prompt: 'Mô tả ảnh',
  fillPrompt: 'Mô tả nội dung cần đặt vào vùng chọn',
  shape: 'Hình dạng',
  fromFrame: 'Theo hình dạng của khung',
  landscape: 'Ngang',
  square: 'Vuông',
  portrait: 'Dọc',
  model: 'ID mô hình',
  cost: '“Tạo” gửi mô tả tới {provider}, nhà cung cấp AI của bạn, và họ tính phí cho ảnh.',
  fillCost:
    '“Tạo” gửi mô tả và phần ảnh xung quanh vùng chọn tới {provider}, nhà cung cấp AI của bạn, và họ tính phí cho ảnh.',
  generate: 'Tạo',
  cancel: 'Hủy',
  close: 'Đóng',
  started: 'Generating the picture…',
  working: 'Đang tạo ảnh… {seconds} giây. {provider} vẫn có thể tính phí nếu bạn hủy.',
  refused: '{provider} từ chối mô tả này theo quy tắc nội dung của họ. Hãy sửa mô tả rồi thử lại.',
  noPicture: '{provider} không gửi ảnh nào. Có thể mô tả đã bị từ chối: hãy sửa rồi thử lại.',
  changed: 'Cài đặt AI đã thay đổi nên chưa gửi gì. Đóng cửa sổ này rồi thử lại.',
  change: 'Thay đổi ảnh hiện có',
  changePrompt: 'Mô tả nội dung cần thay đổi',
  changeCost:
    '“Tạo” gửi mô tả và ảnh hiện có, theo phần đã cắt nhưng không kèm bộ lọc và hình dạng, tới {provider}, nhà cung cấp AI của bạn, và họ tính phí cho ảnh.',
  count: 'Số ảnh để chọn',
  each: '{provider} tính phí cho từng ảnh.',
  choose: 'Chọn ảnh muốn dùng. Các ảnh khác không được giữ, và Hủy sẽ bỏ tất cả.',
  option: 'Ảnh {number}',
  unreadable: 'Không đọc được ảnh này nên chưa gửi gì.',
} satisfies PictureStrings
