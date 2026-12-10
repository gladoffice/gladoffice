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
  damaged: 'Tệp này có vẻ đã hỏng hoặc không phải là video',
  noPicture: 'Trình duyệt này không hiển thị được hình ảnh của video nhưng vẫn phát được âm thanh',
  noPictureSilent: 'Trình duyệt này không hiển thị được hình ảnh của video',
  saveFailed: 'Không thể lưu video này ở định dạng này',
  noSound: 'Trình duyệt này không thể mã hóa âm thanh cho {format}: video đã lưu không có âm thanh',
  scaledDown:
    'Trình duyệt này không thể mã hóa {format} ở kích thước video này: đã lưu ở {width} × {height}',
  // English until translated
  opusSound:
    'Âm thanh dùng Opus vì trình duyệt này không mã hóa được AAC. Một số trình phát và ứng dụng có thể không phát được âm thanh này',
  installAdvice:
    'Để thêm hỗ trợ MP4 (H.264 và AAC), hãy chạy {command} trong cửa sổ dòng lệnh rồi khởi động lại GladOffice.',
  installAdviceGeneric:
    'Để thêm hỗ trợ MP4 (H.264 và AAC), hãy cài nhóm phần bổ trợ “bad” của GStreamer từ bản phân phối Linux đang dùng rồi khởi động lại GladOffice.',
} satisfies Record<keyof typeof en, string>
