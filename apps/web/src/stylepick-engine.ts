// SPDX-License-Identifier: Apache-2.0
// stylepick's engine behind the editors' one adapter (docs/spec/editors.md, Applying a
// style): the only module that knows the engine's own API. The engine is code only; a
// style's values and its options are static files under the template files'
// `stylepick/` folder (stylepick.md 5.8.11), fetched here once each. This module is one
// chunk that knows its own address, so the preview worker imports the very file the page
// loaded and the second load comes from the HTTP cache.
import type { StyleEngine, StyleItems } from '@gladoffice/artboard/style-service'
import {
  applyStyle,
  composeStyle,
  optionPath,
  stylePath,
  type OptionFile,
  type ResolvedStyle,
} from '@gladoffice/stylepick/engine'

type Item = keyof ResolvedStyle['items']
type ColourValues = ResolvedStyle['values']['colour']

/** a data file by its path below the data folder; rejects when it is missing */
export type ReadData = (path: string) => Promise<unknown>

/** `fetch` below `base` (the data folder's URL) */
export function fetchData(base: string): ReadData {
  return async (path) => {
    const response = await fetch(new URL(path, base))
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
    return response.json()
  }
}

/**
 * The engine as the style service and the preview worker call it, its data read with
 * `read` (each file once; a failed read is tried again next time).
 */
export function createEngine(read: ReadData): StyleEngine<ResolvedStyle> {
  const files = new Map<string, Promise<unknown>>()
  const get = <T>(path: string): Promise<T> => {
    let pending = files.get(path)
    if (!pending) {
      pending = read(path)
      files.set(path, pending)
      pending.catch(() => files.delete(path))
    }
    return pending as Promise<T>
  }
  return {
    async resolveStyle(id: string, items: StyleItems = {}) {
      const base = await get<ResolvedStyle>(stylePath(id)).catch(() => {
        throw new Error(`unknown style ${id}`)
      })
      const tuned = (Object.entries(items) as [Item, string | undefined][]).filter(
        ([item, option]) => option && option !== base.items[item],
      )
      if (!tuned.length) return base
      const options = await Promise.all(
        tuned.map(async ([item, option]) => {
          const file = await get<OptionFile>(optionPath(item, option!)).catch(() => {
            throw new Error(`unknown ${item} option ${option}`)
          })
          return [item, file] as const
        }),
      )
      return composeStyle(base, Object.fromEntries(options))
    },
    // the document's colour option decides light and dark first (stylepick.md 5.8.3);
    // when it cannot be read the engine decides by luminance
    async applyStyle(doc, style, options = {}) {
      const previous = doc.style
        ? await get<OptionFile>(optionPath('colour', doc.style.items.colour)).catch(() => undefined)
        : undefined
      return applyStyle(doc, style, {
        ...options,
        ...(previous ? { previousColour: previous.values as ColourValues } : {}),
      })
    },
  }
}

/** this chunk's URL (in development, this module's) */
export const engineUrl: string = import.meta.url
