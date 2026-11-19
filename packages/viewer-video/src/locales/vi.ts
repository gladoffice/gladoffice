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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'Không thể lưu video này ở định dạng này',
  noSound: 'Trình duyệt này không thể mã hóa âm thanh cho {format}: video đã lưu không có âm thanh',
  scaledDown:
    'Trình duyệt này không thể mã hóa {format} ở kích thước video này: đã lưu ở {width} × {height}',
} satisfies Record<keyof typeof en, string>
