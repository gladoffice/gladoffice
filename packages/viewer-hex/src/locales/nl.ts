// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Dit formaat kan niet worden geopend; weergegeven als hex',
  size: 'Grootte: {size}',
  type: 'Type: {type}',
  unknown: 'Onbekend',
  dump: 'Hexdump',
} satisfies Record<keyof typeof en, string>
