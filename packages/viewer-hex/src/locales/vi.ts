// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Không thể mở định dạng này; hiển thị dưới dạng hex',
  size: 'Kích thước: {size}',
  type: 'Loại: {type}',
  unknown: 'Không xác định',
  dump: 'Kết xuất hex',
} satisfies Record<keyof typeof en, string>
