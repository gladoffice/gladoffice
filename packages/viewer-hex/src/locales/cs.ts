// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Tento formát nelze otevřít; zobrazeno jako hex',
  size: 'Velikost: {size}',
  type: 'Typ: {type}',
  unknown: 'Neznámý',
  dump: 'Hexadecimální výpis',
} satisfies Record<keyof typeof en, string>
