// SPDX-License-Identifier: Apache-2.0
// What an .odt loses on its way to Word (docs/spec/docs-format-entry.md, OpenDocument text).
import { strFromU8, strToU8, zipSync } from 'fflate'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import type { ConvertNote } from './index'

const ns = (name: string) => `urn:oasis:names:tc:opendocument:xmlns:${name}:1.0`
const HIDDEN = '*|section[*|display="none"], *|section[*|is-hidden="true"]'

/** The elements that go, or become plain text. */
const LOST = {
  'odt-hidden-section': HIDDEN,
  'odt-section-condition': '*|section[*|condition]',
  'odt-variable': '*|variable-set, *|variable-get, *|variable-input',
  'odt-conditional-text': '*|conditional-text, *|hidden-text',
  'odt-placeholder': '*|placeholder',
  'odt-reference-mark': '*|reference-mark, *|reference-mark-start',
  'odt-script': '*|script',
  'odt-bibliography-source': '*|bibliography-mark',
  'odt-table-formula': '*|table-cell[*|formula]',
  'odt-linked-frame': '[*|chain-next-name]',
}

const label = (el: Element) =>
  ['name', 'identifier', 'chain-next-name', 'formula']
    .map((name) => [...el.attributes].find((each) => each.localName === name)?.value)
    .find(Boolean) ?? el.textContent!.trim()

/**
 * Word has no hidden sections or paragraphs, and LibreOffice writes theirs as text to read: their
 * text becomes hidden text, which both formats have.
 */
function hideText(content: Document): boolean {
  const paragraphs = content.querySelectorAll(
    HIDDEN.replace(/(?=,|$)/g, ' :is(*|p, *|h)') +
      ', :is(*|p, *|h):has(*|hidden-paragraph[*|is-hidden="true"])',
  )
  const styles = content.querySelector('*|automatic-styles')
  if (!paragraphs.length || !styles) return false
  const style = styles.appendChild(content.createElementNS(ns('style'), 'style:style'))
  style.setAttributeNS(ns('style'), 'style:name', 'GladHidden')
  style.setAttributeNS(ns('style'), 'style:family', 'text')
  const look = style.appendChild(content.createElementNS(ns('style'), 'style:text-properties'))
  look.setAttributeNS(ns('text'), 'text:display', 'none')
  for (const paragraph of paragraphs) {
    const span = content.createElementNS(ns('text'), 'text:span')
    span.setAttributeNS(ns('text'), 'text:style-name', 'GladHidden')
    span.append(...paragraph.childNodes)
    paragraph.append(span)
  }
  return true
}

/** The .odt to convert, and what of it the conversion cannot carry. */
export function prepareOdt(bytes: Uint8Array): { bytes: Uint8Array; notes: ConvertNote[] } {
  const notes: ConvertNote[] = []
  try {
    const files = unzipCapped(bytes)
    const xml = trustedHtml(strFromU8(files['content.xml']!))
    const content = new DOMParser().parseFromString(xml, 'application/xml')
    if (content.querySelector('parsererror')) return { bytes, notes }
    for (const [code, selector] of Object.entries(LOST)) {
      const labels = new Set([...content.querySelectorAll(selector)].map(label))
      if (labels.size) notes.push({ code, path: [...labels].join(', '), severity: 'warning' })
    }
    if (hideText(content)) {
      files['content.xml'] = strToU8(new XMLSerializer().serializeToString(content))
      // the file's type is told by its first entry, which is not compressed
      bytes = zipSync({ ...files, mimetype: [files.mimetype!, { level: 0 }] })
    }
  } catch {
    // one with a password, or damaged: the converter says so
  }
  return { bytes, notes }
}
