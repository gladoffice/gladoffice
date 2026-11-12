// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'This format cannot be opened; shown as hex',
  size: 'Size: {size}',
  type: 'Type: {type}',
  unknown: 'Unknown',
  dump: 'Hex dump',
} satisfies Record<keyof typeof en, string>
