// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Web-HTML paste font handling (r181): text copied from a website pasted into
 * a document landed in the theme font instead of the text around it.
 *
 * Two gaps compound:
 *  1. Browsers put the copied site's styles on BLOCK elements when whole
 *     paragraphs are selected (`<p style="font-family:…">text</p>`), but the
 *     docTextStyle mark only parses `span` styles — a whole-paragraph web
 *     copy lost its font/size/color entirely.
 *  2. Sites styled with only generic families (`font-family: sans-serif` —
 *     e.g. Wikipedia) produce no concrete face after the family-chain filter,
 *     so the pasted run has no font at all and renders in the document
 *     default, visibly different from the surrounding text.
 *
 * The pushdown fixes 1 at the HTML level; the fill fixes 2 at the slice
 * level by giving font-less pasted text the insertion point's font slots —
 * the same "formats like typing" rule the plain-text lane already follows.
 * Both apply only to FOREIGN fragments: our own clipboard HTML carries
 * ProseMirror's data-pm-slice wrapper and must keep its exact semantics.
 */
import type { Fragment as PmFragment, Mark, MarkType, Schema } from '@tiptap/pm/model'
import { Fragment } from '@tiptap/pm/model'
import { CODE_BLOCK_PRESET } from '../code-paragraph'

export { isForeignPasteHtml } from './paste-source'

const PUSHDOWN_PROPS = [
  'font-family',
  'font-size',
  'color',
  'background-color',
  'vertical-align',
] as const

/** A property an element gives the text in it: a block's own fill and vertical alignment are
 *  not its text's, and <sup> and <sub> say theirs by name */
function declared(el: HTMLElement, prop: string): string {
  if (prop === 'vertical-align' && /^SU[PB]$/.test(el.tagName))
    return el.tagName === 'SUP' ? 'super' : 'sub'
  const ofText = !/^(background-color|vertical-align)$/.test(prop) || el.tagName === 'SPAN'
  const own = ofText ? el.style.getPropertyValue(prop) : ''
  // a file has no inline code but its font; a page's `monospace` names none
  if (prop === 'font-family' && el.tagName === 'CODE')
    return [own, CODE_BLOCK_PRESET.font].filter(Boolean).join(', ')
  return own
}

/** Excel says a cell's fill by a class (`.xl65 { background: #DDEBF7; … }`) and nothing on it. */
function fillExcelCells(doc: Document): boolean {
  const fills = new Map<string, string>()
  for (const { textContent } of doc.querySelectorAll('style'))
    for (const [, name, rules] of textContent!.matchAll(/\.(xl\d+)\s*\{([^{}]*)\}/g)) {
      const fill = /(?:^|[;\s])background(?:-color)?\s*:\s*([^;]+)/i.exec(rules!)?.[1]
      if (fill) fills.set(name!, fill.trim())
    }
  if (!fills.size) return false
  for (const cell of doc.querySelectorAll<HTMLElement>('td, th')) {
    const fill = [...cell.classList].map((name) => fills.get(name)).find(Boolean)
    // the browser takes nothing but a colour here
    if (fill && !cell.style.backgroundColor) cell.style.backgroundColor = fill
  }
  return true
}

/** Tables keep what the parser reads by itself, but text in one of these inside a cell has its
 *  look from every element around it up to the first block. */
const IN_CELL = 'sup, sub, code'
const INLINE = /^(SPAN|SUP|SUB|CODE)$/

/**
 * Copy block-level inline font/size/color declarations down onto the spans
 * the mark parser reads. Every text node outside tables (and the raised, lowered and code text in
 * them) gets its nearest ancestor declaration per property, either on its existing direct
 * span parent (without overriding what that span declares itself) or via a
 * new wrapping span. Returns the input unchanged on any parse failure.
 */
export function pushDownWebInlineStyles(html: string): string {
  try {
    const doc = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html')
    const body = doc.body
    let changed = fillExcelCells(doc)
    // it names no font, and would hide the one its code element gets
    for (const el of body.querySelectorAll<HTMLElement>('code [style]'))
      if (/^monospace$/i.test(el.style.fontFamily)) el.style.fontFamily = ''
    const textNodes: Text[] = []
    const collect = (el: Element): void => {
      for (const child of [...el.childNodes]) {
        if (child.nodeType === 3 /* TEXT_NODE */) {
          if ((child.textContent ?? '').trim() && (!el.closest('table') || el.closest(IN_CELL)))
            textNodes.push(child as Text)
        } else if (child.nodeType === 1 /* ELEMENT_NODE */) {
          const tag = (child as Element).tagName
          if (tag === 'SCRIPT' || tag === 'STYLE') continue
          collect(child as Element)
        }
      }
    }
    collect(body)

    // nearest inline declaration per property, from the text node's element
    // chain up to (and including) body — blocks and spans alike
    const effective = (node: Text, prop: string): string => {
      const inTable = !!node.parentElement?.closest('table')
      for (let el = node.parentElement; el; el = el.parentElement) {
        if (inTable && !INLINE.test(el.tagName)) continue
        const v = declared(el, prop)
        if (v) return v
        if (el === body) break
      }
      return ''
    }

    for (const node of textNodes) {
      const parent = node.parentElement
      if (!parent) continue
      const wanted: Array<[string, string]> = []
      for (const prop of PUSHDOWN_PROPS) {
        const v = effective(node, prop)
        if (v) wanted.push([prop, v])
      }
      if (wanted.length === 0) continue
      if (parent.tagName === 'SPAN') {
        // `wanted` skipped what the span declares itself, so this only adds
        // the inherited values; nested or shared spans included, since every
        // text child inherits the same chain
        for (const [prop, v] of wanted) {
          if (!parent.style.getPropertyValue(prop)) {
            parent.style.setProperty(prop, v)
            changed = true
          }
        }
      } else {
        const span = doc.createElement('span')
        for (const [prop, v] of wanted) span.style.setProperty(prop, v)
        parent.insertBefore(span, node)
        span.appendChild(node)
        changed = true
      }
    }
    return changed ? body.innerHTML : html
  } catch {
    return html
  }
}

const FONT_SLOT_ATTRS = ['font', 'fontAscii', 'csFont', 'eaSlotEmpty'] as const

/** The docTextStyle font-slot attrs of the insertion point, or null when the
 *  caret text carries no explicit font (pasting there stays font-less and
 *  follows the document default exactly like the surrounding text). */
export function caretFontSlots(
  marks: readonly Mark[],
  markType: MarkType,
): Record<string, unknown> | null {
  const style = marks.find((m) => m.type === markType)
  if (!style) return null
  const slots: Record<string, unknown> = {}
  for (const attr of FONT_SLOT_ATTRS) {
    if (style.attrs[attr] != null) slots[attr] = style.attrs[attr]
  }
  return 'font' in slots || 'fontAscii' in slots || 'csFont' in slots ? slots : null
}

/**
 * Give every pasted text run that ends up with no concrete font the
 * insertion point's font slots (size/color/etc. keep the source values —
 * only the unresolved font falls back, like Word mapping an unknown face).
 * Tables are skipped, matching the pushdown: cell text keeps inheriting.
 */
export function fillMissingRunFonts(
  fragment: PmFragment,
  slots: Record<string, unknown>,
  schema: Schema,
): PmFragment {
  const markType = schema.marks.docTextStyle
  if (!markType) return fragment
  const mapped: import('@tiptap/pm/model').Node[] = []
  fragment.forEach((node) => {
    if (node.type.spec.tableRole === 'table') {
      mapped.push(node)
      return
    }
    if (node.isText) {
      const style = node.marks.find((m) => m.type === markType)
      if (style && (style.attrs.font || style.attrs.fontAscii || style.attrs.csFont)) {
        mapped.push(node)
        return
      }
      const attrs = style ? { ...style.attrs, ...slots } : slots
      const mark = markType.create(attrs)
      mapped.push(node.mark(mark.addToSet(node.marks)))
      return
    }
    mapped.push(node.copy(fillMissingRunFonts(node.content, slots, schema)))
  })
  return Fragment.from(mapped)
}
