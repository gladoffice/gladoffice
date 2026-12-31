// SPDX-License-Identifier: Apache-2.0
// XML tags read with their attributes and namespaces, and one start tag rewritten: the one
// helper for attribute edits in OOXML parts (docs/spec/editors/spreadsheet.md, XML edits).
// Attributes in either quote style, character references decoded, comments, CDATA,
// processing instructions and the doctype skipped, every prefix resolved through the
// bindings in scope. Markup it cannot read is null, so the caller leaves the part alone.
import { escapeMarkup } from './escape'

export interface XmlAttribute {
  readonly name: string
  /** the value with its character references decoded */
  readonly value: string
  /** where the attribute's leading whitespace starts, and where its closing quote ends */
  readonly from: number
  readonly to: number
}

export interface XmlTag {
  readonly kind: 'start' | 'end'
  /** `<` and just past `>` */
  readonly start: number
  readonly end: number
  readonly name: string
  readonly prefix: string | undefined
  readonly local: string
  /** the namespace the element is in, by the bindings in scope; undefined when unbound */
  readonly namespace: string | undefined
  readonly attributes: readonly XmlAttribute[]
  readonly selfClosing: boolean
  /** elements around it (the root is at depth 0) */
  readonly depth: number
  /** just past the name, where the attributes start */
  readonly nameEnd: number
}

const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace'
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function space(code: number): boolean {
  return (
    code === 32 ||
    (code >= 9 && code <= 13) ||
    (code >= 160 && /\s/.test(String.fromCharCode(code)))
  )
}

function decode(value: string): string | null {
  let failed = false
  const out = value.replace(/&([^;&]*);?/g, (whole, body: string) => {
    if (!whole.endsWith(';')) return ((failed = true), whole)
    if (Object.hasOwn(NAMED, body)) return NAMED[body]!
    const code = /^#x([0-9a-f]+)$/i.exec(body)
      ? parseInt(body.slice(2), 16)
      : /^#[0-9]+$/.test(body)
        ? parseInt(body.slice(1), 10)
        : NaN
    // only a character XML allows (XML 1.0, Char)
    const allowed =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    if (!Number.isInteger(code) || !allowed) return ((failed = true), whole)
    return String.fromCodePoint(code)
  })
  return failed ? null : out
}

function split(name: string): { prefix: string | undefined; local: string } {
  const colon = name.indexOf(':')
  return colon < 0
    ? { prefix: undefined, local: name }
    : { prefix: name.slice(0, colon), local: name.slice(colon + 1) }
}

/** Thrown by `xmlTags` for markup it cannot read. */
export class XmlUnreadable extends Error {
  /** where: the start of the tag or section that cannot be read, or the end of the text */
  readonly at: number
  constructor(at = 0) {
    super('unreadable XML markup')
    this.at = at
  }
}

/** Every start and end tag in document order; null when the markup cannot be read (an
 * unclosed tag, quote, comment or section, a repeated attribute, unbalanced elements). */
export function readXmlTags(xml: string): XmlTag[] | null {
  try {
    return [...xmlTags(xml)]
  } catch (error) {
    if (error instanceof XmlUnreadable) return null
    throw error
  }
}

/**
 * The tags of `readXmlTags` one at a time, so a large part is read without holding every
 * tag; throws `XmlUnreadable` where `readXmlTags` answers null (possibly after yielding).
 */
export function* xmlTags(xml: string): Generator<XmlTag, void, undefined> {
  let at = 0
  const fail = (): never => {
    throw new XmlUnreadable(at)
  }
  const open: { name: string; bindings: Map<string, string> | undefined }[] = []
  const resolve = (
    prefix: string | undefined,
    own: Map<string, string> | undefined,
  ): string | undefined => {
    if (prefix === 'xml') return XML_NAMESPACE
    const key = prefix ?? ''
    if (own?.has(key)) return own.get(key) || undefined
    for (let index = open.length - 1; index >= 0; index -= 1) {
      const bound = open[index]!.bindings?.get(key)
      if (bound !== undefined) return bound || undefined
    }
    return undefined
  }
  const skip = (at: number, opener: string, closer: string): number => {
    if (!xml.startsWith(opener, at)) return at
    const close = xml.indexOf(closer, at + opener.length)
    return close < 0 ? fail() : close + closer.length
  }
  for (;;) {
    at = xml.indexOf('<', at)
    if (at < 0) break
    if (xml[at + 1] === '?') {
      at = skip(at, '<?', '?>')
      continue
    }
    if (xml[at + 1] === '!') {
      let next = skip(at, '<!--', '-->')
      if (next === at) next = skip(at, '<![CDATA[', ']]>')
      if (next !== at) {
        at = next
        continue
      }
      // a doctype, with an internal subset in brackets when it has one
      const bracket = xml.indexOf('[', at)
      const close = xml.indexOf('>', at)
      if (close < 0) return fail()
      const end = bracket >= 0 && bracket < close ? xml.indexOf(']>', bracket) : close - 1
      if (end < 0) return fail()
      at = end + 2
      continue
    }
    const closing = xml[at + 1] === '/'
    let cursor = at + (closing ? 2 : 1)
    const nameStart = cursor
    while (
      cursor < xml.length &&
      !space(xml.charCodeAt(cursor)) &&
      xml[cursor] !== '/' &&
      xml[cursor] !== '>'
    )
      cursor += 1
    const name = xml.slice(nameStart, cursor)
    if (name === '') return fail()
    const nameEnd = cursor
    const attributes: XmlAttribute[] = []
    let selfClosing = false
    for (;;) {
      const from = cursor
      while (cursor < xml.length && space(xml.charCodeAt(cursor))) cursor += 1
      if (cursor >= xml.length) return fail()
      if (xml[cursor] === '>') break
      if (xml.startsWith('/>', cursor) && !closing) {
        selfClosing = true
        cursor += 1
        break
      }
      if (closing) return fail()
      const attributeStart = cursor
      while (
        cursor < xml.length &&
        !space(xml.charCodeAt(cursor)) &&
        xml[cursor] !== '=' &&
        xml[cursor] !== '/' &&
        xml[cursor] !== '>'
      )
        cursor += 1
      const attributeName = xml.slice(attributeStart, cursor)
      while (cursor < xml.length && space(xml.charCodeAt(cursor))) cursor += 1
      if (attributeName === '' || xml[cursor] !== '=') return fail()
      cursor += 1
      while (cursor < xml.length && space(xml.charCodeAt(cursor))) cursor += 1
      const quote = xml[cursor]
      if (quote !== '"' && quote !== "'") return fail()
      const close = xml.indexOf(quote, cursor + 1)
      if (close < 0) return fail()
      const raw = xml.slice(cursor + 1, close)
      const value = raw.includes('<') ? null : raw.includes('&') ? decode(raw) : raw
      if (value === null || attributes.some((other) => other.name === attributeName)) return fail()
      cursor = close + 1
      attributes.push({ name: attributeName, value, from, to: cursor })
    }
    const end = cursor + 1
    const { prefix, local } = split(name)
    if (closing) {
      const top = open.pop()
      if (top?.name !== name) return fail()
      yield {
        kind: 'end',
        start: at,
        end,
        name,
        prefix,
        local,
        namespace: resolve(prefix, top.bindings),
        attributes,
        selfClosing: false,
        depth: open.length,
        nameEnd,
      }
    } else {
      let bindings: Map<string, string> | undefined
      for (const { name, value } of attributes) {
        if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue
        bindings ??= new Map()
        bindings.set(name.slice(6), value)
      }
      yield {
        kind: 'start',
        start: at,
        end,
        name,
        prefix,
        local,
        namespace: resolve(prefix, bindings),
        attributes,
        selfClosing,
        depth: open.length,
        nameEnd,
      }
      if (!selfClosing) open.push({ name, bindings })
    }
    at = end
  }
  at = xml.length
  if (open.length > 0) fail()
}

/** XML whitespace around a value, which XML Schema's numbers and booleans collapse. */
const XSD_TRIM = /^[ \t\r\n]+|[ \t\r\n]+$/g

/** An xsd:boolean (`true`, `false`, `1`, `0` with XML whitespace around); undefined for any other text. */
export function xsdBoolean(value: string | undefined): boolean | undefined {
  const text = value?.replace(XSD_TRIM, '')
  return text === 'true' || text === '1'
    ? true
    : text === 'false' || text === '0'
      ? false
      : undefined
}

/** An xsd:unsignedInt (an optional `+` and digits, XML whitespace around); undefined otherwise. */
export function xsdUnsignedInt(value: string | undefined): number | undefined {
  const text = value?.replace(XSD_TRIM, '')
  if (text === undefined || !/^\+?[0-9]+$/.test(text)) return undefined
  const number = Number(text)
  return number <= 4_294_967_295 ? number : undefined
}

/** An attribute's decoded value, by its name as written. */
export function attributeValue(tag: XmlTag, name: string): string | undefined {
  return tag.attributes.find((attribute) => attribute.name === name)?.value
}

/**
 * `xml` with one start tag rewritten: each attribute named in `changes` set to its value
 * (in place, or added at the end) or removed (null); every other attribute stays as written.
 */
export function rewriteStartTag(
  xml: string,
  tag: XmlTag,
  changes: Readonly<Record<string, string | null>>,
): string {
  return xml.slice(0, tag.start) + startTagText(xml, tag, changes) + xml.slice(tag.end)
}

/** The text of one start tag of `xml` with `changes` made (as `rewriteStartTag`). */
export function startTagText(
  xml: string,
  tag: XmlTag,
  changes: Readonly<Record<string, string | null>>,
): string {
  const written = (name: string, value: string) => ` ${name}="${escapeMarkup(value)}"`
  let out = xml.slice(tag.start, tag.nameEnd)
  const done = new Set<string>()
  for (const attribute of tag.attributes) {
    if (!Object.hasOwn(changes, attribute.name)) {
      out += xml.slice(attribute.from, attribute.to)
      continue
    }
    done.add(attribute.name)
    const value = changes[attribute.name]
    if (value !== null && value !== undefined) out += written(attribute.name, value)
  }
  for (const [name, value] of Object.entries(changes))
    if (!done.has(name) && value !== null) out += written(name, value)
  const tail = tag.attributes.at(-1)?.to ?? tag.nameEnd
  return out + xml.slice(tail, tag.end)
}
