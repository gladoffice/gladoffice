// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// workbook.xml read and written by span (@gladoffice/ooxml-repair/opc): its children are
// found by namespace and path (`workbook/definedNames/definedName` in SpreadsheetML, any
// prefix, comments and extension data ignored) and every element this module writes takes
// the prefix of the element it goes into, so a prefixed workbook the read-time prefix pass
// left as it was (it has a comment) saves its defined names, print areas, protection and
// pivot caches like any other (docs/spec/editors/spreadsheet.md, Excel still recalculates).
import {
  appendChild,
  elementMarkup,
  escapeElementText,
  SPREADSHEETML_NAMESPACES,
  spliceSpans,
  withoutSpans,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'

/** CT_Workbook's child order (SpreadsheetML), for placing a new child. */
const WORKBOOK_ORDER = [
  'fileVersion',
  'fileSharing',
  'workbookPr',
  'workbookProtection',
  'bookViews',
  'sheets',
  'functionGroups',
  'externalReferences',
  'definedNames',
  'calcPr',
  'oleSize',
  'customWorkbookViews',
  'pivotCaches',
  'smartTagPr',
  'smartTagTypes',
  'webPublishing',
  'fileRecoveryPr',
  'webPublishObjects',
  'extLst',
]

/** The elements at `path` below the workbook root (`['definedNames', 'definedName']`). */
export function workbookElements(xml: string, path: readonly string[]): XmlElementSpan[] {
  return xmlElements(xml, SPREADSHEETML_NAMESPACES, ['workbook', ...path])
}

/**
 * `xml` with `markup(prefix)` as a new workbook child `local`, written with the root's prefix
 * before the first child that follows it in schema order (else at the end); undefined when
 * the part has no workbook root.
 */
export function insertWorkbookChild(
  xml: string,
  local: string,
  markup: (prefix: string) => string,
): string | undefined {
  const root = xmlElements(xml, SPREADSHEETML_NAMESPACES, ['workbook'])[0]
  if (!root || root.selfClosing) return undefined
  const rank = WORKBOOK_ORDER.indexOf(local)
  const spans = (names: string[]) => names.flatMap((name) => workbookElements(xml, [name]))
  const earlier = spans(WORKBOOK_ORDER.slice(0, rank))
  const later = spans(WORKBOOK_ORDER.slice(rank + 1))
  const after = earlier.length > 0 ? Math.max(...earlier.map((element) => element.end)) : undefined
  const before =
    later.length > 0 ? Math.min(...later.map((element) => element.start)) : root.contentEnd
  // right after the child it follows, unless something else (mc:AlternateContent after
  // workbookPr) stands between that child and the next one: then just before the next
  const at =
    after === undefined || (later.length > 0 && xml.slice(after, before).trim() !== '')
      ? before
      : after
  return spliceSpans(xml, [{ start: at, end: at, text: markup(root.prefix) }])
}

/**
 * `xml` with `markup(prefix)` appended inside workbook child `local` (written with its
 * prefix), creating the child in schema order when there is none.
 */
export function appendToWorkbookChild(
  xml: string,
  local: string,
  markup: (prefix: string) => string,
): string | undefined {
  return (
    appendChild(xml, SPREADSHEETML_NAMESPACES, ['workbook', local], markup) ??
    insertWorkbookChild(xml, local, (prefix) => {
      const name = prefix ? `${prefix}:${local}` : local
      return `<${name}>${markup(prefix)}</${name}>`
    })
  )
}

/**
 * `xml` without workbook child `local` when it holds no element at all: a name inside
 * `mc:AlternateContent`, or any other element, keeps the container.
 */
export function withoutEmptyWorkbookChild(xml: string, local: string): string {
  const container = workbookElements(xml, [local])[0]
  if (!container) return xml
  const content = xml
    .slice(container.contentStart, container.contentEnd)
    .replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  return /<[^/!?]/.test(content) ? xml : withoutSpans(xml, [container])
}

/** `xml` with the open tag of `element` rewritten by `edit`. */
export function editOpenTag(
  xml: string,
  element: XmlElementSpan,
  edit: (tag: string) => string,
): string {
  const tag = xml.slice(element.start, element.contentStart)
  return spliceSpans(xml, [{ start: element.start, end: element.contentStart, text: edit(tag) }])
}

export interface DefinedNameSpan extends XmlElementSpan {
  readonly name: string
  readonly localSheetId: number | undefined
  readonly hidden: boolean
  /** the content as written (entities and CDATA kept), for a copy kept verbatim; `text`
   * is the formula as XML reads it */
  readonly raw: string
}

/** The workbook's defined names, by path: none inside extension data or a comment. */
export function definedNameSpans(xml: string): DefinedNameSpan[] {
  return workbookElements(xml, ['definedNames', 'definedName']).map((element) => {
    const scope = element.attributes.get('localSheetId')
    const hidden = element.attributes.get('hidden')
    return {
      ...element,
      name: element.attributes.get('name') ?? '',
      localSheetId: scope !== undefined && /^\d+$/.test(scope) ? Number(scope) : undefined,
      hidden: hidden === '1' || hidden === 'true',
      raw: xml.slice(element.contentStart, element.contentEnd),
    }
  })
}

/** A defined name element, written with `prefix`; `body` is already escaped, `kept` are the
 * attributes the name had (its comment). */
export function definedNameMarkup(
  prefix: string,
  name: string,
  localSheetId: number | undefined,
  body: string,
  kept: Iterable<readonly [string, string]> = [],
): string {
  const open = elementMarkup(prefix, 'definedName', [
    ['name', name],
    ['localSheetId', localSheetId === undefined ? undefined : String(localSheetId)],
    ...[...kept].filter(([key]) => key !== 'name' && key !== 'localSheetId'),
  ]).slice(0, -2)
  return `${open}>${body}</${prefix ? `${prefix}:` : ''}definedName>`
}

/**
 * `xml` with each defined name's formula replaced by `edit(formula)`: the formula is read as
 * text (entities decoded, CDATA as text) and written back escaped; a name `edit` leaves
 * unchanged stays as written.
 */
export function editDefinedNameBodies(
  xml: string,
  edit: (formula: string, name: string, localSheetId: number | undefined) => string,
): string {
  return spliceSpans(
    xml,
    definedNameSpans(xml).flatMap((element) => {
      if (element.selfClosing) return []
      const formula = edit(element.text, element.name, element.localSheetId)
      if (formula === element.text) return []
      const text = escapeElementText(formula)
      return [{ start: element.contentStart, end: element.contentEnd, text }]
    }),
  )
}

export function workbookDate1904(xml: string): boolean {
  const value = workbookElements(xml, ['workbookPr'])[0]?.attributes.get('date1904')
  return value === '1' || value === 'true'
}
