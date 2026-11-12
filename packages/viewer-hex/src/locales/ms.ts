// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Format ini tidak dapat dibuka; dipaparkan sebagai hex',
  size: 'Saiz: {size}',
  type: 'Jenis: {type}',
  unknown: 'Tidak diketahui',
  dump: 'Longgokan hex',
} satisfies Record<keyof typeof en, string>
