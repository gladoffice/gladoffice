// SPDX-License-Identifier: Apache-2.0
// GladOffice addition to the upstream engine: while a deck is read, every slide parses its
// layout and master again (placeholders, text styles, decoration shapes); a master with large
// custom geometry made that most of the open (the akoka template, 2026-12-09). The engine only
// reads parsed trees (its suite passes with them deep-frozen), so one tree serves every slide.
// A tree is kept from a text's second parse on, so a slide's own shapes keep no tree, and all
// is dropped when the last read in flight ends.
import type { XMLParser } from 'fast-xml-parser'

let scopes = 0
let seen = new WeakMap<XMLParser, Map<string, unknown>>()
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

export function parseShared(parser: XMLParser, xml: string): unknown {
  if (scopes === 0) return parser.parse(xml)
  let texts = seen.get(parser)
  if (!texts) seen.set(parser, (texts = new Map()))
  const known = texts.get(xml)
  if (known !== undefined && known !== ONCE) return known
  const doc: unknown = parser.parse(xml)
  texts.set(xml, known === ONCE ? doc : ONCE)
  return doc
}
