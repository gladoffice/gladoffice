// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Không đọc được công thức này. Hãy kiểm tra mã LaTeX.',
  unknownCommand: 'Lệnh “{name}” ở ký tự thứ {n} không xác định.',
  unknownEnvironment: 'Môi trường “{name}” ở ký tự thứ {n} không xác định.',
  missingClose: 'Thiếu dấu đóng cho “{name}” ở ký tự thứ {n}.',
  unmatchedClose: 'Không có dấu mở tương ứng với “{name}” ở ký tự thứ {n}.',
  missingArgument: '“{name}” ở ký tự thứ {n} cần một đối số.',
  missingEnd: 'Môi trường “{name}” ở ký tự thứ {n} chưa được kết thúc.',
  badDelimiter: 'Không thể dùng “{name}” ở ký tự thứ {n} làm dấu ngoặc.',
  unexpected: '“{name}” không hợp lệ ở ký tự thứ {n}.',
} satisfies Record<keyof typeof en, string>
