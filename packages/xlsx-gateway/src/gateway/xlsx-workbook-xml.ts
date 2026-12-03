// SPDX-License-Identifier: Apache-2.0
// workbook.xml read and written by span (@gladoffice/ooxml-repair/opc): its children are
// found by namespace and path (`workbook/definedNames/definedName` in SpreadsheetML, any
// prefix, comments and extension data ignored) and every element this module writes takes
// the prefix of the element it goes into, so a prefixed workbook the read-time prefix pass
// left as it was (it has a comment) saves its defined names, print areas, protection and
// pivot caches like any other (docs/spec/editors/spreadsheet.md, Excel still recalculates).
import {
  appendChild,
  elementMarkup,
  escapeAttribute,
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

/** `xml` without workbook child `local` when it holds no `child` element. */
export function withoutEmptyWorkbookChild(xml: string, local: string, child: string): string {
  const container = workbookElements(xml, [local])[0]
  if (!container || workbookElements(xml, [local, child]).length > 0) return xml
  return withoutSpans(xml, [container])
}

/**
 * An open tag (or empty element) with attribute `name` set to `value` (in place when it is
 * there, else last), or removed for undefined.
 */
export function withAttribute(tag: string, name: string, value: string | undefined): string {
  const pattern = new RegExp(
    `(\\s+)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(?:"[^"]*"|'[^']*')`,
  )
  if (value === undefined) return tag.replace(pattern, '')
  const written = `${name}="${escapeAttribute(value)}"`
  if (pattern.test(tag)) return tag.replace(pattern, (_all, space: string) => space + written)
  return tag.replace(/\s*(\/?>)$/, ` ${written}$1`)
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
  /** the formula as written (entities kept); '' for an empty element */
  readonly body: string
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
      body: xml.slice(element.contentStart, element.contentEnd),
    }
  })
}

/** A defined name element, written with `prefix`; `body` is already escaped. */
export function definedNameMarkup(
  prefix: string,
  name: string,
  localSheetId: number | undefined,
  body: string,
): string {
  const open = elementMarkup(prefix, 'definedName', [
    ['name', name],
    ['localSheetId', localSheetId === undefined ? undefined : String(localSheetId)],
  ]).slice(0, -2)
  return `${open}>${body}</${prefix ? `${prefix}:` : ''}definedName>`
}

/** `xml` with each defined name's body replaced by `edit(body)` (bodies as written). */
export function editDefinedNameBodies(xml: string, edit: (body: string) => string): string {
  return spliceSpans(
    xml,
    definedNameSpans(xml).flatMap((element) => {
      if (element.selfClosing) return []
      const body = edit(element.body)
      return body === element.body
        ? []
        : [{ start: element.contentStart, end: element.contentEnd, text: body }]
    }),
  )
}
