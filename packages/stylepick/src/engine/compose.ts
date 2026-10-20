// SPDX-License-Identifier: Apache-2.0
/** A style with some items replaced by other options (Fine-tune), from fetched option files. */
import type { Item } from '../items/types'
import type { ResolvedStyle } from './types'

/** An option file: `option/<item>/<id>.json`. */
export interface OptionFile {
  id: string
  values: unknown
}

export function composeStyle(
  base: ResolvedStyle,
  options: Partial<Record<Item, OptionFile>>,
): ResolvedStyle {
  const items = { ...base.items }
  const values = { ...base.values } as Record<Item, unknown>
  for (const [item, option] of Object.entries(options) as [Item, OptionFile][]) {
    items[item] = option.id
    values[item] = option.values
  }
  return { ...base, items, values: values as ResolvedStyle['values'] }
}
