// SPDX-License-Identifier: Apache-2.0
// GladOffice: the worksheet edit path reads its markup with one tag reader
// (@gladoffice/platform/xml-tag; docs/spec/editors/spreadsheet.md, XML edits).
//
// `spellWorksheetPlainly` rewrites a part the text patterns of the edit path could misread
// into the pipeline's own spelling: every tag with double-quoted attributes, one space
// before each, no whitespace around `=`, no raw `>` or `<` in a value, character
// references to plain characters decoded, SpreadsheetML elements without a prefix,
// comments and processing instructions (other than the XML declaration) removed and CDATA
// written as escaped text. A part that is already plain keeps its bytes; a part the reader
// cannot read fails the save with a clear error.
//
// `worksheetCells` walks the cells of <sheetData> with their formula element, so array,
// shared and data-table masters are found by element, never by attribute order.
import { attributeValue, xmlTags, XmlUnreadable, type XmlTag } from '@gladoffice/platform/xml-tag'

const SPREADSHEETML = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])

/** Thrown when a worksheet part cannot be read as XML: the save stops instead of guessing. */
export class WorksheetUnreadableError extends Error {}

const unreadable = (part: string | undefined) =>
  new WorksheetUnreadableError(
    `${part ?? 'A worksheet part'} cannot be read as XML (an unclosed tag, quote or comment, ` +
      'a repeated attribute or unbalanced elements) — the edit cannot be saved.',
  )

const DECLARATION = /^\uFEFF?<\?xml\s[^?]*\?>/

/// Anything the plain spelling has not: a comment, CDATA or processing instruction, a tag
/// with a tab or line break, whitespace around `=` or a single-quoted value, a raw `>` in
/// a value, a character reference (other than whitespace, which stays a reference), or a
/// prefix bound to SpreadsheetML.
const ODD_SPELLING = new RegExp(
  [
    '<!--',
    '<!\\[CDATA\\[',
    '<\\?',
    `<[^<>]*(?:[\\t\\n\\r]|\\s=|=\\s|=')`,
    '="[^"<>]*>',
    '&#(?!(?:9|10|13|x9|xA|xa|xD|xd);)',
    'xmlns:[\\w.-]+\\s*=\\s*["\'](?:http://schemas\\.openxmlformats\\.org/spreadsheetml/2006/main|http://purl\\.oclc\\.org/ooxml/spreadsheetml/main)["\']',
  ].join('|'),
)

/** `xml` in the pipeline's plain spelling (see the module comment); `part` names it in errors. */
export function spellWorksheetPlainly(xml: string, part?: string): string {
  const prologEnd = DECLARATION.exec(xml)?.[0].length ?? 0
  if (!ODD_SPELLING.test(xml.slice(prologEnd))) return xml
  const parts: string[] = [xml.slice(0, prologEnd)]
  let cursor = prologEnd
  // the default namespace in scope, per open element
  const defaults: (string | undefined)[] = []
  try {
    for (const tag of xmlTags(xml)) {
      parts.push(plainText(xml.slice(cursor, tag.start), part))
      cursor = tag.end
      const inherited = defaults.at(-1)
      if (tag.kind === 'end') {
        defaults.pop()
        parts.push(`</${plainName(tag, inherited, part)}>`)
        continue
      }
      const own = tag.attributes.find((attribute) => attribute.name === 'xmlns')
      const scope = own === undefined ? inherited : own.value
      let text = `<${plainName(tag, scope, part)}`
      for (const attribute of tag.attributes) {
        text += ` ${attribute.name}="${plainValue(xml.slice(attribute.from, attribute.to))}"`
      }
      parts.push(text + (tag.selfClosing ? '/>' : '>'))
      if (!tag.selfClosing) defaults.push(scope)
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) throw unreadable(part)
    throw error
  }
  parts.push(plainText(xml.slice(cursor), part))
  return parts.join('')
}

/// A SpreadsheetML element loses its prefix where the default namespace is SpreadsheetML
/// too; where it is not, the element cannot be spelled without one and the save stops.
function plainName(tag: XmlTag, defaultNamespace: string | undefined, part?: string): string {
  if (tag.prefix === undefined || !SPREADSHEETML.has(tag.namespace ?? '')) return tag.name
  if (defaultNamespace !== tag.namespace) {
    throw new WorksheetUnreadableError(
      `${part ?? 'A worksheet part'} writes <${tag.name}> with a SpreadsheetML prefix where ` +
        'the default namespace is another one — the edit cannot be saved.',
    )
  }
  return tag.local
}

/// One attribute as written (` name = 'value'`) → its value in double quotes: references to
/// plain characters decoded, markup characters and whitespace references kept escaped, a
/// raw tab or line break written as the space XML reads it as.
function plainValue(written: string): string {
  const quote = written.at(-1)!
  const raw = written.slice(written.indexOf(quote, written.indexOf('=')) + 1, -1)
  return raw
    .replace(/&#(x[0-9a-fA-F]+|[0-9]+);/g, (reference, body: string) => {
      const code = body.startsWith('x') ? parseInt(body.slice(1), 16) : Number(body)
      const character = String.fromCodePoint(code)
      if (/[\t\n\r]/.test(character)) return `&#${code};`
      return MARKUP[character] ?? character
    })
    .replace(/[\t\n\r]/g, ' ')
    .replace(/["<>]/g, (character) => MARKUP[character]!)
}

const MARKUP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

/// Text between two tags: comments and processing instructions removed, CDATA written as
/// escaped text, character data kept. A doctype stops the save.
function plainText(text: string, part?: string): string {
  if (!text.includes('<')) return text
  let out = ''
  let at = 0
  for (let open = text.indexOf('<'); open >= 0; open = text.indexOf('<', at)) {
    out += text.slice(at, open)
    if (text.startsWith('<!--', open)) at = text.indexOf('-->', open + 4) + 3
    else if (text.startsWith('<?', open)) at = text.indexOf('?>', open + 2) + 2
    else if (text.startsWith('<![CDATA[', open)) {
      const close = text.indexOf(']]>', open + 9)
      out += text.slice(open + 9, close).replace(/[&<>]/g, (character) => MARKUP[character]!)
      at = close + 3
    } else throw unreadable(part)
  }
  return out + text.slice(at)
}

export interface WorksheetFormula {
  /** where the <f> element starts and ends */
  readonly start: number
  readonly end: number
  readonly type: string | undefined
  readonly ref: string | undefined
  readonly si: string | undefined
  /** the formula text as written (references not decoded) */
  readonly text: string
}

export interface WorksheetCell {
  /** where the <c> element starts and ends */
  readonly start: number
  readonly end: number
  readonly address: string | undefined
  readonly style: string | undefined
  readonly formula: WorksheetFormula | undefined
}

/**
 * The cells of the worksheet's <sheetData> in document order, each with its formula
 * element; only real SpreadsheetML elements count (never a comment), whatever the
 * attribute order or quotes. A part the reader cannot read throws a clear error.
 */
export function* worksheetCells(xml: string, part?: string): Generator<WorksheetCell> {
  let sheetData = -1
  let cell: { tag: XmlTag; formula?: WorksheetFormula } | undefined
  let formula: XmlTag | undefined
  const formulaOf = (open: XmlTag, end: number, text: string): WorksheetFormula => ({
    start: open.start,
    end,
    type: attributeValue(open, 't'),
    ref: attributeValue(open, 'ref'),
    si: attributeValue(open, 'si'),
    text,
  })
  const cellOf = (open: XmlTag, end: number, found?: WorksheetFormula): WorksheetCell => ({
    start: open.start,
    end,
    address: attributeValue(open, 'r'),
    style: attributeValue(open, 's'),
    formula: found,
  })
  try {
    for (const tag of xmlTags(xml)) {
      if (!SPREADSHEETML.has(tag.namespace ?? '')) continue
      if (tag.local === 'sheetData' && tag.depth === 1) {
        sheetData = tag.kind === 'start' && !tag.selfClosing ? tag.depth : -1
        continue
      }
      if (sheetData < 0) continue
      if (tag.local === 'c' && tag.depth === sheetData + 2) {
        if (tag.kind === 'start' && tag.selfClosing) yield cellOf(tag, tag.end)
        else if (tag.kind === 'start') cell = { tag }
        else if (cell) {
          yield cellOf(cell.tag, tag.end, cell.formula)
          cell = undefined
        }
      } else if (cell && tag.local === 'f' && tag.depth === sheetData + 3) {
        if (tag.kind === 'start' && tag.selfClosing) cell.formula = formulaOf(tag, tag.end, '')
        else if (tag.kind === 'start') formula = tag
        else if (formula) {
          cell.formula = formulaOf(formula, tag.end, xml.slice(formula.end, tag.start))
          formula = undefined
        }
      }
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) throw unreadable(part)
    throw error
  }
}
