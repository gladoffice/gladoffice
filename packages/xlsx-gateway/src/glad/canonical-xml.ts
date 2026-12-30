// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The one strict reader of every part a save touches (the workbook, its relationships, the
// package relationships and every worksheet; docs/spec/editors/spreadsheet.md, Canonical
// parts). It yields the part in the save pipeline's canonical spelling or refuses it, so the
// text patterns later in the pipeline never meet a spelling they could misread:
// - an optional byte-order mark and XML declaration first; no other comment, processing
//   instruction or doctype anywhere;
// - SpreadsheetML (Transitional or Strict) and package relationships only in the default
//   namespace: a prefixed element of either refuses;
// - no SpreadsheetML element anywhere inside mc:AlternateContent (a Fallback the save does
//   not edit would disagree with its Choice; Codex review 12), except the object markup
//   Excel writes that way and no save rewrites inside: SpreadsheetML <oleObjects>,
//   <oleObject>, <controls>, <control> with what they hold (the structure pass moves an
//   object's anchors in both branches) and <legacyDrawing>, matched by namespace, never by
//   a local name alone; a cell, formula, value or inline string (<c>, <f>, <v>, <is>)
//   inside mc:AlternateContent refuses even there (Codex review 13); an AlternateContent
//   around other vocabularies only (Excel's x15ac:absPath in nearly every workbook) is kept;
// - start tags `<name a="v" b="w">` or `<name/>`, one space before each attribute, double
//   quotes, values with `&`, `<`, `>`, `"`, tab and line breaks as references and every other
//   character plain; end tags `</name>`; CDATA written as escaped text.
// A canonical part comes back as the same string; only a part that must be re-spelled is
// copied. Markup the tag reader cannot read refuses too.
import { SPREADSHEETML_NAMESPACES } from '@gladoffice/ooxml-repair/opc'
import { partPath } from '@gladoffice/platform/part-path'
import { xmlTags, XmlUnreadable, type XmlTag } from '@gladoffice/platform/xml-tag'

/** The SpreadsheetML object markup Excel writes inside mc:AlternateContent. */
const OBJECT_MARKUP = new Set(['oleObjects', 'oleObject', 'controls', 'control'])
/** SpreadsheetML that carries a cell's value: never kept inside mc:AlternateContent. */
const VALUE_MARKUP = new Set(['c', 'f', 'v', 'is'])

/** A part the save cannot rewrite safely; the save stops with this message. */
export class NonCanonicalPart extends Error {
  constructor(
    readonly part: string,
    readonly reason: string,
  ) {
    super(
      `This workbook uses XML features GladOffice can't safely rewrite (${reason} in ${part}); ` +
        'save it as a new copy from Excel, or remove them, and try again.',
    )
    this.name = 'NonCanonicalPart'
  }
}

// Transitional, Strict and the Excel 2007 beta namespace, as every package reader takes them
const SPREADSHEETML = new Set<string>(SPREADSHEETML_NAMESPACES)
const PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const MARKUP_COMPATIBILITY = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const TRANSITIONAL_TYPES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const STRICT_TYPES = 'http://purl.oclc.org/ooxml/officeDocument/relationships/'

const MICROSOFT_TYPES = 'http://schemas.microsoft.com/office/2006/relationships/'

/**
 * Whether a relationship's Type is exactly the type `kind` (Transitional or Strict, and for
 * Excel's macro sheets Microsoft's own namespace, as Excel writes them), never a vendor type
 * that merely ends the same way (Codex reviews 12 and 13).
 */
export const isRelationshipType = (
  type: string,
  kind:
    | 'officeDocument'
    | 'worksheet'
    | 'chartsheet'
    | 'dialogsheet'
    | 'sheetMetadata'
    | 'table'
    | 'xlMacrosheet'
    | 'xlIntlMacrosheet',
): boolean =>
  type === TRANSITIONAL_TYPES + kind ||
  type === STRICT_TYPES + kind ||
  ((kind === 'xlMacrosheet' || kind === 'xlIntlMacrosheet') && type === MICROSOFT_TYPES + kind)

/**
 * Which part the save reads through the canonical reader: a worksheet exactly
 * (canonicalPart), the workbook and every relationships part through packagePart; undefined
 * for any other part.
 */
export function canonicalKind(xml: string, path: string): 'package' | 'worksheet' | undefined {
  if (path.toLowerCase().endsWith('.rels')) return 'package'
  let local: string | undefined
  try {
    // the root, past any comment or processing instruction before it
    local = xmlTags(xml).next().value?.local
  } catch (error) {
    if (!(error instanceof XmlUnreadable)) throw error
    // unreadable before the root: a part named like a governed one is refused by canonicalPart
    return /(^|\/)(workbook|sheet[^/]*)\.xml$/i.test(path) ? 'worksheet' : undefined
  }
  return local === 'workbook' ? 'package' : local === 'worksheet' ? 'worksheet' : undefined
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\t': '&#9;',
  '\n': '&#10;',
  '\r': '&#13;',
}
/** An attribute value as the canonical spelling writes it. */
const canonicalValue = (value: string): string =>
  value.replace(/[&<>"\t\n\r]/g, (character) => ESCAPES[character]!)
const escapeText = (text: string): string => text.replace(/[&<>]/g, (c) => ESCAPES[c]!)

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/// An attribute's value as XML reads it from the text as written: a raw tab or line break
/// is a space (attribute-value normalization), a reference is its character. The tag
/// reader has already checked every reference.
function readValue(written: string): string {
  const quote = written.at(-1)!
  const raw = written.slice(written.indexOf(quote, written.indexOf('=')) + 1, -1)
  return raw
    .replace(/\r\n|[\t\n\r]/g, ' ')
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|\w+);/g, (_reference, body: string) =>
      body.startsWith('#x')
        ? String.fromCodePoint(parseInt(body.slice(2), 16))
        : body.startsWith('#')
          ? String.fromCodePoint(Number(body.slice(1)))
          : NAMED[body]!,
    )
}

function canonicalStart(xml: string, tag: XmlTag): boolean {
  let end = tag.nameEnd
  for (const { name, value, from, to } of tag.attributes) {
    // Whitespace around "=" and character references only lengthen the spelling.
    if (
      xml[from] !== ' ' ||
      xml[to - 1] !== '"' ||
      to - from !== name.length + value.length + 4 ||
      /[>\t\n\r]/.test(value)
    )
      return false
    end = to
  }
  return end + (tag.selfClosing ? 2 : 1) === tag.end
}

function startTagText(xml: string, tag: XmlTag): string {
  let text = `<${tag.name}`
  for (const attribute of tag.attributes)
    text += ` ${attribute.name}="${canonicalValue(readValue(xml.slice(attribute.from, attribute.to)))}"`
  return text + (tag.selfClosing ? '/>' : '>')
}

/** an optional byte-order mark (U+FEFF), then the XML declaration */
const DECLARATION = new RegExp('^\\uFEFF?<\\?xml\\s[^?]*\\?>')

/**
 * The part in the canonical spelling (the same string when it already is), or
 * NonCanonicalPart naming `part` and what it holds. Works on a whole part or on a band of
 * a worksheet (its start, some rows, its end).
 */
export function canonicalPart(xml: string, part: string): string {
  return readPart(xml, part, false).text
}

/** How a workbook or relationships part reaches a save (packagePart). */
export interface PackagePartText {
  /** the canonical spelling, or the part as written when `kept` says why */
  readonly text: string
  /**
   * why the part is kept as written: `markup` when it holds a comment or processing
   * instruction (no text pass may rewrite it), `spelling` when it only has prefixed
   * elements or defined names inside mc:AlternateContent
   */
  readonly kept?: 'markup' | 'spelling'
}

/**
 * A workbook or relationships part as a save reads it (docs/spec/editors/spreadsheet.md,
 * Canonical parts): the canonical spelling when it has one; else, when all that stands in
 * the way is what the namespace-aware writers of the workbook and its relationships handle
 * as written (fix/b39-integration: comments, processing instructions, prefixed elements,
 * defined names inside mc:AlternateContent), the part as it is, saying why. Anything else
 * refuses as canonicalPart does. Worksheets are not read this way: the values pass reads
 * them exactly (canonicalPart).
 */
export function packagePart(xml: string, part: string): PackagePartText {
  return readPart(xml, part, true)
}

function readPart(xml: string, part: string, tolerant: boolean): PackagePartText {
  const refuse = (reason: string): never => {
    throw new NonCanonicalPart(part, reason)
  }
  let kept: PackagePartText['kept']
  const keep = (why: 'markup' | 'spelling') => {
    if (kept !== 'markup') kept = why
  }
  let out: string[] | undefined
  let copied = 0
  const replace = (from: number, to: number, text: string) => {
    out ??= []
    out.push(xml.slice(copied, from), text)
    copied = to
  }
  /// Text between two tags: CDATA becomes escaped text; anything else with `<` refuses.
  const between = (from: number, to: number) => {
    let at = xml.indexOf('<', from)
    while (at >= 0 && at < to) {
      if (xml.startsWith('<![CDATA[', at)) {
        const close = xml.indexOf(']]>', at + 9)
        replace(at, close + 3, escapeText(xml.slice(at + 9, close)))
        at = xml.indexOf('<', close + 3)
        continue
      }
      const comment = xml.startsWith('<!--', at)
      const instruction = xml.startsWith('<?', at)
      if (tolerant && (comment || instruction)) {
        keep('markup')
        const close = xml.indexOf(comment ? '-->' : '?>', at)
        at = close < 0 ? -1 : xml.indexOf('<', close)
        continue
      }
      refuse(comment ? 'a comment' : instruction ? 'a processing instruction' : 'a doctype')
    }
  }
  // the declaration is the one processing instruction kept
  let cursor = DECLARATION.exec(xml)?.[0].length ?? 0
  let alternateContent = 0
  // per open element, whether it is SpreadsheetML object markup; how many are open
  const open: boolean[] = []
  let objects = 0
  try {
    for (const tag of xmlTags(xml)) {
      if (xml.indexOf('<', cursor) !== tag.start) between(cursor, tag.start)
      cursor = tag.end
      const governed =
        tag.namespace !== undefined &&
        (SPREADSHEETML.has(tag.namespace) || tag.namespace === PACKAGE_RELATIONSHIPS)
      if (tag.kind === 'end') {
        if (tag.end - tag.start !== tag.name.length + 3)
          replace(tag.start, tag.end, `</${tag.name}>`)
        if (tag.local === 'AlternateContent' && tag.namespace === MARKUP_COMPATIBILITY)
          alternateContent -= 1
        if (open.pop()) objects -= 1
        continue
      }
      if (governed && tag.prefix !== undefined) {
        if (tolerant) keep('spelling')
        else refuse(`a prefixed element <${tag.name}>`)
      }
      if (tag.local === 'AlternateContent' && tag.namespace === MARKUP_COMPATIBILITY) {
        if (!tag.selfClosing) alternateContent += 1
      } else if (governed && alternateContent > 0) {
        const spreadsheet = SPREADSHEETML.has(tag.namespace!)
        const objectMarkup =
          spreadsheet &&
          !VALUE_MARKUP.has(tag.local) &&
          (objects > 0 || OBJECT_MARKUP.has(tag.local) || tag.local === 'legacyDrawing')
        if (tolerant && SPREADSHEETML.has(tag.namespace!) && tag.local === 'definedName')
          keep('spelling')
        else if (!objectMarkup) refuse(`a <${tag.local}> inside mc:AlternateContent`)
      }
      const object =
        tag.namespace !== undefined &&
        SPREADSHEETML.has(tag.namespace) &&
        OBJECT_MARKUP.has(tag.local)
      if (!tag.selfClosing) {
        open.push(object)
        if (object) objects += 1
      }
      if (canonicalStart(xml, tag)) continue
      const text = startTagText(xml, tag)
      if (tag.end - tag.start !== text.length || !xml.startsWith(text, tag.start))
        replace(tag.start, tag.end, text)
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) refuse('markup the reader cannot read')
    throw error
  }
  if (xml.indexOf('<', cursor) >= 0) between(cursor, xml.length)
  // kept as written: the namespace-aware writers take it so
  if (kept) return { text: xml, kept }
  if (!out) return { text: xml }
  out.push(xml.slice(copied))
  return { text: out.join('') }
}

/** One relationship of a relationships part. */
export interface RelationshipTarget {
  readonly id: string
  readonly type: string
  /** the Target as written, references decoded */
  readonly target: string
  /** the package path it names; undefined for an external target or one that names no part */
  readonly part: string | undefined
  readonly external: boolean
}

/** The part a relationships part describes: `xl/_rels/workbook.xml.rels` → `xl/workbook.xml`. */
function sourceOfRelationships(relsPath: string): string {
  return relsPath.replace(/(^|\/)_rels\/([^/]*)\.rels$/, '$1$2')
}

/**
 * Every relationship of a relationships part, read through the canonical reader and
 * resolved from the part it describes. A duplicate Id or two officeDocument relationships
 * refuse; a target that names no part is the caller's to judge, as only it knows the part it needs.
 */
export function relationshipTargets(
  relsXml: string,
  relsPath: string,
  options: { read?: boolean } = {},
): RelationshipTarget[] {
  if (options.read) return readRelationships(relsXml, relsPath)
  // read by namespace, so a comment or a prefix is read as the writers read it (packagePart)
  const xml = packagePart(relsXml, relsPath).text
  const from = sourceOfRelationships(relsPath)
  const found: RelationshipTarget[] = []
  const ids = new Set<string>()
  let documents = 0
  for (const tag of xmlTags(xml)) {
    if (tag.kind !== 'start' || tag.local !== 'Relationship') continue
    const value = (name: string) => tag.attributes.find((a) => a.name === name)?.value
    const id = value('Id')
    const type = value('Type')
    const target = value('Target')
    if (id === undefined || type === undefined || target === undefined)
      throw new NonCanonicalPart(relsPath, 'a relationship without Id, Type or Target')
    if (ids.has(id)) throw new NonCanonicalPart(relsPath, `two relationships with Id ${id}`)
    ids.add(id)
    if (isRelationshipType(type, 'officeDocument')) documents += 1
    if (documents > 1) throw new NonCanonicalPart(relsPath, 'two officeDocument relationships')
    const external = value('TargetMode') === 'External'
    const part = external ? undefined : partPath(from, target.split('#', 1)[0] ?? '')
    found.push({ id, type, target, part: part ?? undefined, external })
  }
  return found
}

/**
 * The relationships of a part for a read (Codex review 13): no canonical check and no
 * refusal; a relationship without Id, Type or Target, or with a target that names no part,
 * is skipped, and the first of two with one Id wins. Throws XmlUnreadable only on markup
 * the tag reader cannot read.
 */
function readRelationships(relsXml: string, relsPath: string): RelationshipTarget[] {
  const from = sourceOfRelationships(relsPath)
  const found: RelationshipTarget[] = []
  const ids = new Set<string>()
  for (const tag of xmlTags(relsXml)) {
    if (tag.kind !== 'start' || tag.local !== 'Relationship') continue
    const value = (name: string) => tag.attributes.find((a) => a.name === name)?.value
    const id = value('Id')
    const type = value('Type')
    const target = value('Target')
    if (id === undefined || type === undefined || target === undefined || ids.has(id)) continue
    ids.add(id)
    const external = value('TargetMode') === 'External'
    const part = external ? undefined : partPath(from, target.split('#', 1)[0] ?? '')
    if (!external && part === null) continue
    found.push({ id, type, target, part: part ?? undefined, external })
  }
  return found
}
