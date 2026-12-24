// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import { XMLValidator } from 'fast-xml-parser'
import { patchSlideXml, type OpenedPptx } from '../index'

/** each slide part's bytes that need no check: as opened, or found well-formed by a save */
const known = new WeakMap<OpenedPptx['archive'], Map<string, Uint8Array>>()

/** the slides as the file had them: a save passes them through, damaged or not */
export function trustSlides({ archive, deck }: OpenedPptx): void {
  const parts = new Map<string, Uint8Array>()
  for (const { path } of deck.slides) parts.set(path, archive.entries.get(path)!)
  known.set(archive, parts)
}

function check(path: string, xml: string): void {
  // a byte-order mark before the declaration is no markup
  const result = XMLValidator.validate(xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml)
  if (result !== true)
    throw new Error(`Refusing to save damaged XML in ${path} (line ${result.err.line})`)
  // the validator lets an ampersand that starts no reference through (comments and CDATA
  // may hold one)
  const markup = xml.includes('<!')
    ? xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    : xml
  if (/&(?![A-Za-z_][\w.-]*;|#\d+;|#x[0-9A-Fa-f]+;)/.test(markup))
    throw new Error(`Refusing to save damaged XML in ${path} (a bare ampersand)`)
}

/** Stops a save that would write a changed slide that is not well-formed XML */
export function checkSlides({ archive, deck }: OpenedPptx): void {
  let parts = known.get(archive)
  if (!parts) known.set(archive, (parts = new Map()))
  for (const slide of deck.slides) {
    const { path } = slide
    const xml = patchSlideXml(slide)
    const bytes = archive.entries.get(path)
    if (xml !== slide.originalXml) check(path, xml)
    else if (bytes && parts.get(path) !== bytes) {
      check(path, Buffer.from(bytes).toString('utf8'))
      parts.set(path, bytes)
    }
  }
}
