// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'この形式は開けないため、16進で表示しています',
  size: 'サイズ: {size}',
  type: '種類: {type}',
  unknown: '不明',
  dump: '16進ダンプ',
} satisfies Record<keyof typeof en, string>
