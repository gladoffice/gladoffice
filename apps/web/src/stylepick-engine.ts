// SPDX-License-Identifier: Apache-2.0
// stylepick's engine behind the editors' one adapter (docs/spec/editors.md, Changing design
// items): the only module that knows the engine's own API. The engine is code only; option
// values (and the gallery's style values) are static files under the template files'
// `stylepick/` folder (stylepick.md 5.8.11), fetched here once each. This module is one
// chunk that knows its own address, so the preview worker imports the very file the page
// loaded and the second load comes from the HTTP cache.
import type {
  DesignEngine,
  DesignItems,
  StyleEngine,
  StyleItems,
} from '@gladoffice/artboard/style-service'
import {
  applyItems,
  applyStyle,
  composeStyle,
  designOf,
  optionPath,
  stylePath,
  type DesignItem,
  type ItemChoice,
  type ItemOptions,
  type OptionFile,
  type ResolvedStyle,
} from '@gladoffice/stylepick/engine'
import { fetchData, type ReadData } from './stylepick-data'

type Item = keyof ResolvedStyle['items']
type ColourValues = ResolvedStyle['values']['colour']

// the preview worker reads the data with the same reader
export { fetchData, type ReadData }

/**
 * The engine as the design service and the preview worker call it, its data read with
 * `read` (each file once; a failed read is tried again next time). `resolveStyle` and
 * `applyStyle` are the template gallery's whole styles, until its rework.
 */
export function createEngine(read: ReadData): DesignEngine & StyleEngine<ResolvedStyle> {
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
  /** an option's values; an unknown option is an Error naming it */
  const values = async (item: Item, id: string) =>
    (
      await get<OptionFile>(optionPath(item, id)).catch(() => {
        throw new Error(`unknown ${item} option ${id}`)
      })
    ).values
  return {
    // the chosen options, with the recorded colour as the previous one and the other
    // recorded items as current (stylepick.md 5.9); a recorded file that cannot be read is
    // left out
    async applyItems(doc, items: DesignItems, options = {}) {
      const chosen = Object.entries(items).filter(([, id]) => id) as [DesignItem, string][]
      const choice = Object.fromEntries(
        await Promise.all(
          chosen.map(async ([item, id]) => [item, { id, values: await values(item, id) }]),
        ),
      ) as ItemChoice
      const recorded = Object.entries(designOf(doc).items).filter(
        ([item, id]) => id && (item === 'colour' || !(item in items)),
      ) as [DesignItem, string][]
      const known = await Promise.all(
        recorded.map(async ([item, id]) => [item, await values(item, id).catch(() => undefined)]),
      )
      const current = Object.fromEntries(
        known.filter(([item, v]) => v !== undefined && item !== 'colour'),
      ) as ItemOptions['current']
      const previous = known.find(([item]) => item === 'colour')?.[1] as ColourValues | undefined
      return applyItems(doc, choice, {
        ...options,
        ...(previous ? { previousColour: previous } : {}),
        ...(current && Object.keys(current).length ? { current } : {}),
      })
    },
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
    // the gallery's cards are templates: no recorded colour to start from
    async applyStyle(doc, style, options = {}) {
      return applyStyle(doc, style, options)
    },
  }
}

/** this chunk's URL (in development, this module's) */
export const engineUrl: string = import.meta.url
