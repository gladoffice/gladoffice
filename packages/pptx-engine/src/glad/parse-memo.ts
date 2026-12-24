// SPDX-License-Identifier: Apache-2.0
// While a deck is read, every slide parses its layout and master again (placeholders, text styles,
// decoration shapes); a master with large custom geometry made that most of the open. The engine
// only reads parsed trees, so one tree serves every slide. A tree is kept from a text's second
// parse on, so a slide's own shapes keep no tree, and all is dropped when the last read ends.
import { XMLParser as FastXmlParser } from 'fast-xml-parser'

let scopes = 0
let seen = new WeakMap<FastXmlParser, Map<string, unknown>>()
const ONCE = Symbol('seen once')

export function beginParseMemo(): void {
  scopes++
}

export function endParseMemo(): void {
  if (--scopes === 0) seen = new WeakMap()
}

/** runs a whole import or export (many slide reads over the same parts) under one memo */
export async function withParseMemo<T>(run: () => Promise<T>): Promise<T> {
  beginParseMemo()
  try {
    return await run()
  } finally {
    endParseMemo()
  }
}

/** the engine's parser, which gives one text's tree again while a memo is open */
export class XMLParser extends FastXmlParser {
  // the engine passes the text alone; a validating parse is never shared
  override parse(
    xml: string | Uint8Array,
    validate: Parameters<FastXmlParser['parse']>[1] = false,
  ) {
    if (scopes === 0 || typeof xml !== 'string' || validate) return super.parse(xml, validate)
    let texts = seen.get(this)
    if (!texts) seen.set(this, (texts = new Map()))
    const known = texts.get(xml)
    if (known !== undefined && known !== ONCE) return known
    const doc: unknown = super.parse(xml)
    texts.set(xml, known === ONCE ? doc : ONCE)
    return doc
  }
}
