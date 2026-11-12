// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notebook',
  emptyNotebook: '此Notebook没有单元格',
  htmlOutput: 'HTML输出',
  notNotebook: '此文件不是可读取的Jupyter Notebook',
} satisfies Record<keyof typeof en, string>
