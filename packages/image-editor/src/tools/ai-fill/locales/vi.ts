// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'Xóa vật thể hoặc khuyết điểm bằng mô hình AI. Mô hình được tải xuống ở lần dùng đầu tiên (khoảng 14 MB).',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
