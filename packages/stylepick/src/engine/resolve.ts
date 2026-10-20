// SPDX-License-Identifier: Apache-2.0
/**
 * The full item data, for tools and tests (docs/spec/stylepick.md 5.8.11): a style id plus tuned
 * items → the option values the engine writes. The app never loads this module; it fetches the
 * static files `tools/engine/build-static.ts` writes from it.
 */
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import type { ColourValues } from '../items/colour'
import { ITEMS, type Item } from '../items/types'
import { applyStyle, type ApplyOptions } from './apply'
import { designOf } from './design'
import { DATA_VERSION, defaultsOf, optionOf, styleName } from './data'
import type { ResolvedStyle } from './types'

export type { ResolvedStyle } from './types'

/** Throws an Error naming the id for an unknown style (unless `items` names all eleven), item or option. */
export function resolveStyle(id: string, items: Partial<Record<Item, string>> = {}): ResolvedStyle {
  for (const key of Object.keys(items))
    if (!(ITEMS as readonly string[]).includes(key)) throw new Error(`unknown style item ${key}`)
  const defaults = defaultsOf(id)
  if (!defaults && ITEMS.some((item) => !items[item])) throw new Error(`unknown style ${id}`)
  const chosen = {} as Record<Item, string>
  const values = {} as Record<Item, unknown>
  for (const item of ITEMS) {
    const optionId = items[item] ?? defaults![item][0]!
    const option = optionOf(item, optionId)
    if (!option) throw new Error(`unknown ${item} option ${optionId}`)
    chosen[item] = optionId
    values[item] = option.values
  }
  return {
    id,
    name: styleName(id) ?? { en: id },
    version: DATA_VERSION,
    items: chosen,
    values: values as ResolvedStyle['values'],
  }
}

/** One option's values from the full data. */
export function optionValues<V = unknown>(item: Item, id: string): V | undefined {
  return optionOf(item, id)?.values as V | undefined
}

/** applyStyle with the document's previous colour option looked up, as the app does. */
export function restyle(
  doc: ArtboardDocument,
  style: ResolvedStyle,
  options: Omit<ApplyOptions, 'previousColour'> = {},
) {
  const recorded = designOf(doc).items.colour
  const previousColour = recorded ? optionValues<ColourValues>('colour', recorded) : undefined
  return applyStyle(doc, style, { ...options, ...(previousColour ? { previousColour } : {}) })
}
