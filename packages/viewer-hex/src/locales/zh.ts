// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: '无法打开此格式，已以十六进制显示',
  size: '大小：{size}',
  type: '类型：{type}',
  unknown: '未知',
  dump: '十六进制转储',
} satisfies Record<keyof typeof en, string>
