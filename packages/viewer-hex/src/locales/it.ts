// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Questo formato non può essere aperto; mostrato in esadecimale',
  size: 'Dimensione: {size}',
  type: 'Tipo: {type}',
  unknown: 'Sconosciuto',
  dump: 'Dump esadecimale',
} satisfies Record<keyof typeof en, string>
