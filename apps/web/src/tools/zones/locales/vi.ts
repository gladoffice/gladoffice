// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Ngày',
  chooseDate: 'Chọn ngày',
  previousMonth: 'Tháng trước',
  nextMonth: 'Tháng sau',
  time: 'Giờ tại {city}',
  now: 'Bây giờ',
  copy: 'Sao chép giờ tại mọi thành phố ở thời điểm này',
  add: 'Thêm thành phố, quốc gia hoặc vùng lãnh thổ',
  nothingFound:
    'Không tìm thấy thành phố. Hãy thử tìm một thành phố lớn hơn ở gần đó hoặc quốc gia hay vùng lãnh thổ tương ứng.',
  yourTime: 'Giờ của bạn',
  remove: 'Xóa {city}',
  workingHours: 'Giờ làm việc: từ {from} đến {to}',
  everyone: 'Khung giờ làm việc chung',
  nobody: 'Không có thời điểm nào nằm trong giờ làm việc của tất cả các thành phố.',
  forward: 'Ngày {date}, chỉnh đồng hồ tiến thêm {time}',
  back: 'Ngày {date}, chỉnh đồng hồ lùi lại {time}',
} satisfies Record<keyof typeof en, string>
