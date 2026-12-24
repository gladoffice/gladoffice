// SPDX-License-Identifier: Apache-2.0
// What an .odt loses on its way to Word (docs/spec/docs-format-entry.md, OpenDocument text).
import { strFromU8, strToU8, zipSync } from 'fflate'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import type { ConvertNote } from './index'

const ns = (name: string) => `urn:oasis:names:tc:opendocument:xmlns:${name}:1.0`
const SECTION = '*|section[*|display="none"], *|section[*|is-hidden="true"]'
const PARAGRAPH = '*|p, *|h'
const REMARK = '*|annotation, *|annotation-end, *|change'

/** The elements that go, or become plain text. */
const LOST = {
  'odt-hidden-section': SECTION,
  'odt-section-condition': '*|section[*|condition]',
  'odt-variable': '*|variable-set, *|variable-get, *|variable-input',
  'odt-conditional-text': '*|conditional-text, *|hidden-text',
  'odt-placeholder': '*|placeholder',
  'odt-reference-mark': '*|reference-mark, *|reference-mark-start',
  'odt-script': '*|p *|script, *|h *|script',
  'odt-bibliography-source': '*|bibliography-mark',
  'odt-table-formula': '*|table:has(*|table-cell[*|formula])',
  'odt-linked-frame': '*|frame:has(> [*|chain-next-name])',
}

const NAMED = /^(name|identifier)$/
/** The elements by name or kind, never by their words, which may be hidden ones. */
function note(code: string, elements: Element[]): ConvertNote[] {
  const name = (el: Element) => [...el.attributes].find((each) => NAMED.test(each.localName))?.value
  const path = [...new Set(elements.map((el) => name(el) || el.localName))].join(', ')
  return elements.length ? [{ code, path, severity: 'warning' }] : []
}

/**
 * Word has no hidden sections or paragraphs, and LibreOffice writes theirs to read: their text
 * becomes hidden text, which both formats have. What cannot be hidden so (a picture, a box, a
 * comment, a tracked deletion) is taken out and returned.
 */
function hide(part: Document, roots: Element[]): Element[] {
  const inner = roots.flatMap((root) => [...root.querySelectorAll('*')])
  const out = inner.filter((el) => el.namespaceURI === ns('drawing') || el.matches(REMARK))
  for (const el of out) el.remove()
  const style = part.createElementNS(ns('style'), 'style:style')
  style.setAttributeNS(ns('style'), 'style:name', 'GladHidden')
  style.setAttributeNS(ns('style'), 'style:family', 'text')
  const look = style.appendChild(part.createElementNS(ns('style'), 'style:text-properties'))
  look.setAttributeNS(ns('text'), 'text:display', 'none')
  part.querySelector('*|automatic-styles')!.append(style)
  const inside = roots.flatMap((root) => [root, ...root.querySelectorAll(PARAGRAPH)])
  for (const paragraph of new Set(inside.filter((el) => el.matches(PARAGRAPH)))) {
    const span = part.createElementNS(ns('text'), 'text:span')
    span.setAttributeNS(ns('text'), 'text:style-name', 'GladHidden')
    span.append(...paragraph.childNodes)
    paragraph.append(span)
  }
  return out
}

/** The .odt to convert, and what of it the conversion cannot carry. */
export function prepareOdt(bytes: Uint8Array): { bytes: Uint8Array; notes: ConvertNote[] } {
  try {
    // styles.xml has the headers and footers
    const files = unzipCapped(bytes, undefined, (name) => /^(content|styles)\.xml$/.test(name))
    const parts = Object.entries(files).map(([name, data]) => {
      const xml = strFromU8(data)
      return { name, part: new DOMParser().parseFromString(trustedHtml(xml), 'application/xml') }
    })
    const all = (css: string) => parts.flatMap(({ part }) => [...part.querySelectorAll(css)])
    if (all('parsererror').length) throw new Error('not well-formed')
    const notes = Object.entries(LOST).flatMap(([code, selector]) => note(code, all(selector)))
    const out: Element[] = []
    const changed: Record<string, Uint8Array> = {}
    for (const { name, part } of parts) {
      const fields = part.querySelectorAll('*|hidden-paragraph[*|is-hidden="true"]')
      const roots = [...fields].map((field) => field.closest(PARAGRAPH)!)
      roots.push(...part.querySelectorAll(SECTION))
      if (!roots.length) continue
      out.push(...hide(part, roots))
      changed[name] = strToU8(new XMLSerializer().serializeToString(part))
    }
    notes.push(...note('odt-hidden-object-left-out', out))
    if (!Object.keys(changed).length) return { bytes, notes }
    const rest = unzipCapped(bytes)
    // the file's type is told by its first entry, which is not compressed
    const mimetype: [Uint8Array, { level: 0 }] = [rest.mimetype!, { level: 0 }]
    return { bytes: zipSync({ ...rest, ...changed, mimetype }), notes }
  } catch {
    // one with a password, or damaged, the converter refuses; one it can read is not checked
    return { bytes, notes: [{ code: 'odt-hidden-text-may-show', path: '', severity: 'warning' }] }
  }
}
