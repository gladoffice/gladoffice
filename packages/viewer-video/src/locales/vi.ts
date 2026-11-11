// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Phát',
  pause: 'Tạm dừng',
  frameBack: 'Khung hình trước',
  frameForward: 'Khung hình sau',
  position: 'Vị trí',
  speed: 'Tốc độ',
  volume: 'Âm lượng',
  mute: 'Tắt tiếng',
  unmute: 'Bật tiếng',
  fullScreen: 'Toàn màn hình',
  exitFullScreen: 'Thoát toàn màn hình',
  markStart: 'Đặt điểm bắt đầu',
  markEnd: 'Đặt điểm kết thúc',
  clearPart: 'Xóa đoạn đã chọn',
  part: 'Đoạn {start} – {end}',
  saveFrame: 'Lưu khung hình dưới dạng PNG',
  editFrame: 'Chỉnh sửa khung hình trong Hình ảnh',
  cannotPlay: 'Trình duyệt này không thể phát video này',
  saveFailed: 'Không thể lưu video này ở định dạng này',
} satisfies Record<keyof typeof en, string>
