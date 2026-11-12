// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Format ini tidak dapat dibuka; ditampilkan sebagai hex',
  size: 'Ukuran: {size}',
  type: 'Jenis: {type}',
  unknown: 'Tidak diketahui',
  dump: 'Dump hex',
} satisfies Record<keyof typeof en, string>
