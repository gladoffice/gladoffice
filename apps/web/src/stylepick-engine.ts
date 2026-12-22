// SPDX-License-Identifier: Apache-2.0
// stylepick's engine behind the editors' one adapter (docs/spec/editors.md, Changing design
// items): the only module that knows the engine's own API. The engine is code only; option
// values are static files under the template files'
// `stylepick/` folder (stylepick.md 5.8.11), fetched here once each. This module is one
// chunk that knows its own address, so the preview worker imports the very file the page
// loaded and the second load comes from the HTTP cache.
import type { DesignEngine, DesignItems, StyleNever } from '@gladoffice/artboard/style-service'
import {
  applyItems,
  designOf,
  schemeOf,
  neverPath,
  optionPath,
  stylePath,
  type ColourValues,
  type DesignItem,
  type ItemChoice,
  type ItemOptions,
  type OptionFile,
} from '@gladoffice/stylepick/engine'
import type { StyleOptionIds } from '@gladoffice/stylepick/engine/blank'
// Types only: a value import made this chunk import the page's style-service chunk (where
// Rollup put stylepick-data), and through it the chunk with Vite's modulepreload polyfill,
// which reads `document` when it loads and so broke the preview worker.
import type { ReadData } from './stylepick-data'

/** every style item, the design items and texture, ornaments and layout */
type StyleItem = Parameters<typeof optionPath>[0]

/**
 * The engine as the design service and the preview worker call it, its data read with
 * `read` (each file once; a failed read is tried again next time).
 */
export function createEngine(read: ReadData): DesignEngine {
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
  const values = async (item: StyleItem, id: string) =>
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
    // a blank in a whole style (editors.md, Start blank in a style): the style's own option
    // of every item from its bucket, each option's values, then the engine; an unknown style
    // is an Error naming it; Start blank is its own chunk, loaded on first use
    async styleBlank(doc, style) {
      const { styleBlank, stylePath } = await import('@gladoffice/stylepick/engine/blank')
      const bucket = await get<Record<string, StyleOptionIds>>(stylePath(style)).catch(() => ({}))
      const items = (bucket as Record<string, StyleOptionIds>)[style]
      if (!items) throw new Error(`unknown style ${style}`)
      const entries = await Promise.all(
        Object.entries(items).map(
          async ([item, id]) => [item, await values(item as StyleItem, id)] as const,
        ),
      )
      return styleBlank(
        doc,
        style,
        items,
        Object.fromEntries(entries) as Parameters<typeof styleBlank>[3],
      )
    },
    // a style's never list and its own option of every item (stylepick.md 4.5): the one
    // never file, read once, and the style's bucket; undefined for a style without a list. A
    // never file that cannot be read rejects (design_check then says the check did not run)
    async styleRules(style) {
      const lists = await get<Record<string, StyleNever>>(neverPath)
      const never = (lists as Record<string, StyleNever>)[style]
      if (!never) return undefined
      // an unread bucket keeps the check, its fixes saying the style's own could not be loaded
      const bucket = await get<Record<string, StyleOptionIds>>(stylePath(style)).catch(
        () => undefined,
      )
      if (!bucket) return { style, never, own: {}, ownUnread: true as const }
      return { style, never, own: (bucket as Record<string, StyleOptionIds>)[style] ?? {} }
    },
    // a DESIGN.md as the document's design (stylepick.md 8.1): the parser is its own chunk,
    // loaded on the import; the recorded options' values are read as for any change
    async importDesignMd(doc, markdown, { has }) {
      const { importDesignMd } = await import('@gladoffice/stylepick/designmd/import')
      const recorded = Object.entries(designOf(doc).items).filter(([, id]) => id) as [
        DesignItem,
        string,
      ][]
      const known = await Promise.all(
        recorded.map(async ([item, id]) => [item, await values(item, id).catch(() => undefined)]),
      )
      const current = Object.fromEntries(
        known.filter(([, v]) => v !== undefined),
      ) as ItemOptions['current'] & { colour?: ColourValues }
      return importDesignMd(doc, markdown, { has, current })
    },
    // the recorded colour option's two sets, else worked out from the document's own
    // colours (stylepick.md 5.10); a recorded file that cannot be read counts as none
    async scheme(doc) {
      const id = designOf(doc).items.colour
      const colour = id ? await values('colour', id).catch(() => undefined) : undefined
      return schemeOf(doc, colour as ColourValues | undefined)
    },
  }
}

/** this chunk's URL (in development, this module's) */
export const engineUrl: string = import.meta.url
