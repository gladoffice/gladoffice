// SPDX-License-Identifier: Apache-2.0
/** One authored option of an item library, its name in English (write-authored.ts). */
import type { ItemOption } from '../../src/items/types'

export type Temperament = Partial<Record<string, number>>
export type Suits = { temperament?: Temperament; categories?: string[]; avoid?: string[] }
export const opt = <V>(id: string, en: string, values: V, suits: Suits = {}): ItemOption<V> => ({
  id,
  name: { en },
  suits,
  values,
})
