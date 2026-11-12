// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: 'Notebook này không có ô nào',
  htmlOutput: 'Kết quả HTML',
  notNotebook: 'Tệp này không phải là notebook Jupyter có thể đọc',
} satisfies Record<keyof typeof en, string>
