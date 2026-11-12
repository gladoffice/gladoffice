// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Dieses Format kann nicht geöffnet werden; als Hex angezeigt',
  size: 'Größe: {size}',
  type: 'Typ: {type}',
  unknown: 'Unbekannt',
  dump: 'Hexdump',
} satisfies Record<keyof typeof en, string>
