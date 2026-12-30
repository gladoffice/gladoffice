// SPDX-License-Identifier: Apache-2.0
/**
 * Pasted HTML is untrusted. Tiptap fills every node and mark attribute that has no
 * `parseHTML` of its own from the HTML attribute of the same name, so without a
 * guard a pasted `rawrpr="…"` or `sdtpr="…"` lands in the model and saves verbatim
 * into the document XML. Here "not read from HTML" is the default: every attribute
 * gets a `parseHTML` that returns null, which leaves the parse rule's own `getAttrs`
 * value (the typed `data-para` / `data-doc-style` payloads, a picture's image and
 * size) in place. An attribute keeps an explicit `parseHTML` only when it validates
 * what it reads; those are listed in HTML_PARSED_ATTRIBUTES.
 */
import type { AnyExtension, Attributes, Extensions, GlobalAttributes } from '@tiptap/core'

/** Attributes with their own validating parseHTML, per node/mark type. A test
 *  enumerates every attribute of the editor lists against this list. */
export const HTML_PARSED_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  // whether a pasted table has lines of its own (`pastedGrid`)
  docTable: ['borders', 'noOwnBorders'],
  // merged cells from our own copies and from Word/web tables (positive integers), their
  // borders (a known line style, a width in range, a hex colour: paste-word.ts) and fill (hex)
  docTableCell: ['colspan', 'rowspan', 'borders', 'fill'],
  docTableHeader: ['colspan', 'rowspan', 'borders', 'fill'],
  // an inline equation copied within GladOffice, by its token (math-clipboard.ts)
  docInlineMath: ['omml', 'latex', 'text'],
  // a field copied within GladOffice, by its token (math-clipboard.ts)
  instrField: ['instr', 'beginXml', 'dirty', 'code', 'simple'],
}

const fromNothing = () => null

/** The attributes with `parseHTML: () => null` added where none is declared. */
export function htmlInert<T extends Record<string, object | undefined>>(attrs: T): T {
  const out: Record<string, object | undefined> = {}
  for (const [name, spec] of Object.entries(attrs)) {
    // Docs renderers read node.attrs / mark.attrs directly. Tiptap otherwise merges
    // every model attribute into an unused HTMLAttributes object for every run and cell.
    out[name] = { rendered: false, parseHTML: fromNothing, ...spec }
  }
  return out as T
}

/** A span attribute (colspan/rowspan) read from HTML: a whole number from 1 to 1000. */
export function htmlSpanAttr(name: string) {
  return (el: HTMLElement): number | null => {
    const raw = el.getAttribute(name)
    if (raw == null || !/^\s*\d{1,4}\s*$/.test(raw)) return null
    const value = Number(raw)
    return value >= 1 && value <= 1000 ? value : null
  }
}

/** The extensions (and the ones they add) with every attribute HTML-inert by default. */
export function withHtmlInertAttributes<T extends Extensions>(extensions: T): T {
  return extensions.map((extension) =>
    (extension as AnyExtension).extend({
      addAttributes(this: { parent?: () => Attributes }) {
        return htmlInert(this.parent?.() ?? {})
      },
      addGlobalAttributes(this: { parent?: () => GlobalAttributes }) {
        return (this.parent?.() ?? []).map((global) => ({
          ...global,
          attributes: htmlInert(global.attributes),
        }))
      },
      addExtensions(this: { parent?: () => Extensions }) {
        return withHtmlInertAttributes(this.parent?.() ?? [])
      },
    } as never),
  ) as T
}
