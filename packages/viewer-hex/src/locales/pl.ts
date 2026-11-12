// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Tego formatu nie można otworzyć; wyświetlono jako hex',
  size: 'Rozmiar: {size}',
  type: 'Typ: {type}',
  unknown: 'Nieznany',
  dump: 'Zrzut szesnastkowy',
} satisfies Record<keyof typeof en, string>
