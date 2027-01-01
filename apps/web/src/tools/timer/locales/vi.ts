// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  countdown: 'Đếm ngược',
  stopwatch: 'Bấm giờ',
  timer: 'Hẹn giờ',
  hours: 'Giờ',
  minutes: 'Phút',
  seconds: 'Giây',
  start: 'Bắt đầu',
  pause: 'Tạm dừng',
  goOn: 'Tiếp tục',
  startOver: 'Bắt đầu lại',
  moreTime: 'Thêm {time}',
  stopSound: 'Tắt âm báo',
  remove: 'Xóa bộ hẹn giờ này',
  endsAt: 'Kết thúc lúc {time}',
  paused: 'Đã tạm dừng',
  over: 'Hết giờ',
  sound: 'Âm báo khi hết giờ',
  notification: 'Thông báo khi hết giờ',
  notificationBlocked:
    'Thông báo của GladOffice đang tắt. Bạn có thể bật trong phần cài đặt trình duyệt hoặc máy tính.',
  fullScreen: 'Toàn màn hình',
  leaveFullScreen: 'Thoát toàn màn hình',
  stop: 'Dừng',
  lap: 'Vòng',
  laps: 'Các vòng',
  lapTime: 'Thời gian',
  total: 'Tổng',
  reset: 'Đặt lại',
} satisfies Record<keyof typeof en, string>
