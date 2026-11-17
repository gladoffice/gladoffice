// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: '笔记本',
  emptyNotebook: '此笔记本没有单元格',
  htmlOutput: 'HTML输出',
  notNotebook: '此文件不是可读取的Jupyter笔记本',
} satisfies Record<keyof typeof en, string>
