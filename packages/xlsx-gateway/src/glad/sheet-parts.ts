// SPDX-License-Identifier: Apache-2.0
// What the small XML writers hand to ours: src/gateway/xlsx-hyperlinks.ts, xlsx-namespace.ts and
// xlsx-defined-names.ts, each read as XML and written by span.
import {
  addRelationship,
  EMPTY_RELATIONSHIPS,
  readRelationships,
  setAttribute,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import { readXmlTags, startTagText, xmlTags, XmlUnreadable } from '@gladoffice/platform/xml-tag'
import { formatAddress, parseRange } from '../domain/cell-address'
import { withFutureFunctionMarkers } from '../gateway/future-functions'
import {
  DefinedNameError,
  escapeXmlText,
  validateName,
  type DefinedNamesState,
} from '../gateway/xlsx-defined-names'
import {
  escapeXmlAttribute,
  HYPERLINK_REL_TYPE,
  type HyperlinkEdit,
  type HyperlinkPatch,
} from '../gateway/xlsx-hyperlinks'
import {
  NORMALIZABLE_NAMESPACES,
  OFFICE_RELATIONSHIPS_NAMESPACE,
  SPREADSHEETML_NAMESPACE,
} from '../gateway/xlsx-namespace'
import { NonCanonicalPart } from './canonical-xml'
import { joinLongTexts } from './excel-limits'
import { remainingRefs } from './move-references'
import { placeSheetChild } from './sheet-children'
import { nextFreeRelationshipIds } from './sheet-list'
import {
  appendToWorkbookChild,
  definedNameMarkup,
  definedNameSpans,
  withoutEmptyWorkbookChild,
} from './xlsx-workbook-xml'

export function applyHyperlinkEdits(
  worksheetXml: string,
  relsXml: string | null,
  edits: readonly HyperlinkEdit[],
): HyperlinkPatch {
  // one pass over each part: a sheet may gain thousands of links in one save
  const targets = new Map(edits.map((edit) => [formatAddress(edit.row, edit.column), edit.target]))
  const merged = new Set(
    [...worksheetXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g)].map(([, ref]) =>
      ref!.replaceAll('$', ''),
    ),
  )
  const unused = new Set<string>()
  let xml = worksheetXml.replace(
    /<hyperlink\b[^>]*?\bref="([^"]+)"[^>]*\/>/g,
    (element, ref: string) => {
      const range = ref.replaceAll('$', '')
      const anchor = range.split(':')[0]!
      if (!targets.has(anchor)) return element
      if (range.includes(':') && !merged.has(range))
        return remainingRefs([range], [parseRange(anchor)])
          .map((part) => setAttribute(element, 'ref', part))
          .join('')
      const relId = /\br:id="([^"]+)"/.exec(element)?.[1]
      if (relId !== undefined) unused.add(relId)
      return ''
    },
  )
  for (const [, relId] of xml.matchAll(/<hyperlink\b[^>]*?\br:id="([^"]+)"/g)) unused.delete(relId!)

  let rels = relsXml
  if (rels !== null && unused.size > 0) {
    // read as XML and removed by span (@gladoffice/ooxml-repair/opc): either quote, any
    // prefix, an end tag; a commented copy is never the one removed
    rels = withoutSpans(
      rels,
      readRelationships(rels).filter(({ id }) => id !== undefined && unused.has(id)),
    )
  }
  const external = [...targets].flatMap(([ref, target]) =>
    target === null || target.startsWith('#') ? [] : [{ ref, target }],
  )
  const relIds = new Map<string, string>()
  if (external.length > 0) {
    rels ??= EMPTY_RELATIONSHIPS
    nextFreeRelationshipIds(rels, external.length).forEach((id, index) =>
      relIds.set(external[index]!.ref, id),
    )
    // inside the root with its prefix, a self-closing root opened
    rels = addRelationship(
      rels,
      ...external.map(({ ref, target }) => ({
        id: relIds.get(ref)!,
        type: HYPERLINK_REL_TYPE,
        target,
        external: true,
      })),
    )
  }
  const elements = [...targets].map(([ref, target]) => {
    if (target === null) return ''
    return target.startsWith('#')
      ? `<hyperlink ref="${ref}" location="${escapeXmlAttribute(target.slice(1))}"/>`
      : `<hyperlink ref="${ref}" r:id="${relIds.get(ref)}"/>`
  })
  xml = insertHyperlinkElement(xml, elements.join(''))

  // An emptied section must go — Excel repairs `<hyperlinks/>` with no children.
  xml = xml.replace(/<hyperlinks>\s*<\/hyperlinks>/, '')
  return { worksheetXml: xml, relsXml: rels, relsChanged: rels !== relsXml }
}

function insertHyperlinkElement(xml: string, element: string): string {
  if (xml.includes('</hyperlinks>')) {
    return xml.replace('</hyperlinks>', () => `${element}</hyperlinks>`)
  }
  const section = `<hyperlinks>${element}</hyperlinks>`
  return placeSheetChild(xml, 'hyperlinks', section)
}

/// Elements the pipeline appends carry r:-prefixed attributes; some
/// producers bind r on individual elements only, so the host root gets the
/// conventional binding before such an element is inserted.
/// GladOffice: the root is found with the tag reader (the part is canonical on the save
/// path: no comment or processing instruction before it); markup it cannot read is left.
/// A part that binds the prefix to another namespace anywhere cannot take an `r:id` safely,
/// so the save stops (Codex review 11). A caller that writes the id under another prefix
/// (one the part leaves free, xlsx-sheets.ts) passes it.
export function ensureRelationshipNamespace(
  partXml: string,
  part = 'a part the save edits',
  prefix = 'r',
): string {
  let root
  try {
    root = xmlTags(partXml).next().value
  } catch (error) {
    if (error instanceof XmlUnreadable) return partXml
    throw error
  }
  if (!root || root.kind !== 'start') return partXml
  for (const match of partXml.matchAll(/\sxmlns:([\w.-]+)\s*=\s*(["'])([^"']*)\2/g))
    if (match[1] === prefix && match[3] !== OFFICE_RELATIONSHIPS_NAMESPACE)
      throw new NonCanonicalPart(
        part,
        `the prefix ${prefix} bound to ${match[3]} rather than the Office relationships namespace`,
      )
  if (root.attributes.some((a) => a.name === `xmlns:${prefix}`)) return partXml
  // right after the root's name, where producers write their bindings
  const binding = ` xmlns:${prefix}="${OFFICE_RELATIONSHIPS_NAMESPACE}"`
  return partXml.slice(0, root.nameEnd) + binding + partXml.slice(root.nameEnd)
}

export function normalizeOoxmlPartPrefix(xml: string): string {
  // GladOffice: read with the tag reader (@gladoffice/platform/xml-tag: either quote style,
  // references decoded, comments, CDATA and processing instructions skipped), the prefix
  // resolved by its bindings and removed tag by tag at the reader's positions. A part where
  // any element of the namespace is not written with the root's own prefix, the prefix or
  // the default namespace is bound anywhere else, or an unprefixed element is in no
  // namespace (it would move into the default one), is left as it is. The root is read
  // first, so an unprefixed part (nearly every one) costs one tag, not a list of all of
  // them (Codex review 11).
  let first
  try {
    first = xmlTags(xml).next().value
  } catch (error) {
    if (error instanceof XmlUnreadable) return xml
    throw error
  }
  if (!first || first.prefix === undefined) return xml
  const tags = readXmlTags(xml)
  const rootTag = tags?.[0]
  const prefix = rootTag?.prefix
  const uri = rootTag?.namespace
  if (!tags || !rootTag || prefix === undefined || uri === undefined) return xml
  if (!NORMALIZABLE_NAMESPACES.has(uri)) return xml
  for (const tag of tags) {
    if (tag.kind !== 'start') continue
    // the namespace written with another prefix, or none, would stay out of the patterns
    if (tag.namespace === uri && tag.prefix !== prefix) return xml
    // an unprefixed element in no namespace would gain the default one
    if (tag.prefix === undefined) return xml
    for (const attribute of tag.attributes) {
      // an existing default binding would capture the de-prefixed elements
      if (attribute.name === 'xmlns') return xml
      // the prefix rebound to another namespace deeper in the tree
      if (attribute.name === `xmlns:${prefix}` && attribute.value !== uri) return xml
    }
  }
  // Attributes may still use the prefix, by name or in a value (mc:Ignorable,
  // mc:Choice Requires, a QName); keep its binding alongside then.
  const namesPrefix = (value: string) =>
    value.split(/\s+/).some((token) => token === prefix || token.startsWith(`${prefix}:`))
  const keepsPrefix = tags.some((tag) =>
    tag.attributes.some(
      (attribute) =>
        attribute.name.startsWith(`${prefix}:`) ||
        (!attribute.name.startsWith('xmlns') && namesPrefix(attribute.value)),
    ),
  )
  const changes: Record<string, string | null> = { xmlns: uri }
  if (!keepsPrefix) changes[`xmlns:${prefix}`] = null
  // The pipeline appends elements carrying r:-prefixed attributes (new
  // <sheet r:id=...>); these producers bind r per element, not on the root,
  // so a root-level binding keeps such additions well-formed.
  const rBindings = tags.flatMap((tag) =>
    tag.kind === 'start' ? tag.attributes.filter((attribute) => attribute.name === 'xmlns:r') : [],
  )
  if (
    uri === SPREADSHEETML_NAMESPACE &&
    !rootTag.attributes.some((attribute) => attribute.name === 'xmlns:r') &&
    rBindings.every((binding) => binding.value === OFFICE_RELATIONSHIPS_NAMESPACE)
  )
    changes['xmlns:r'] = OFFICE_RELATIONSHIPS_NAMESPACE
  // Each element of the prefix loses it at its own position; the root start tag also
  // gets its bindings rewritten.
  const named = `${prefix}:`
  const parts: string[] = []
  let cursor = 0
  for (const tag of tags) {
    if (tag.prefix !== prefix) continue
    const open = tag.kind === 'end' ? '</' : '<'
    const text = tag === rootTag ? startTagText(xml, tag, changes) : xml.slice(tag.start, tag.end)
    parts.push(xml.slice(cursor, tag.start), open + text.slice(open.length + named.length))
    cursor = tag.end
  }
  parts.push(xml.slice(cursor))
  return parts.join('')
}

export function applyDefinedNamesState(workbookXml: string, state: DefinedNamesState): string {
  // Same name may repeat across different scopes, never within one.
  const keyOf = (name: string, scope: number | undefined) => `${name}\u0000${scope ?? -1}`
  const preserved = new Set(state.preserveNames.map((entry) => keyOf(entry.name, entry.sheetIndex)))
  const existing = definedNameSpans(workbookXml)
  const attributes = new Map(
    existing
      .filter((element) => !isUnmodeledDefinedName(element))
      .map((element) => [keyOf(element.name, element.localSheetId), element.attributes]),
  )
  const seen = new Set<string>()
  for (const entry of state.names) {
    validateName(entry.name)
    const key = keyOf(entry.name, entry.sheetIndex)
    if (preserved.has(key)) {
      throw new DefinedNameError(
        `The name "${entry.name}" also exists in a form the editor cannot model — ` +
          'saving would duplicate it.',
      )
    }
    if (seen.has(key)) {
      throw new DefinedNameError(`The name "${entry.name}" is defined twice.`)
    }
    seen.add(key)
  }

  // Drop every modeled entry by its span, keeping built-ins, hidden names, and
  // preserve-listed ones in place.
  let xml = withoutSpans(
    workbookXml,
    existing.filter(
      (element) =>
        !isUnmodeledDefinedName(element) &&
        !preserved.has(keyOf(element.name, element.localSheetId)),
    ),
  )
  // new names go inside the section with its prefix (the section is made in schema
  // order, after sheets, functionGroups and externalReferences, when there is none)
  if (state.names.length > 0) {
    const added = appendToWorkbookChild(xml, 'definedNames', (prefix) =>
      state.names
        .map(({ name, formula, sheetIndex }) =>
          definedNameMarkup(
            prefix,
            name,
            sheetIndex,
            escapeXmlText(withFutureFunctionMarkers(joinLongTexts(formula.replace(/^=/, '')))),
            attributes.get(keyOf(name, sheetIndex)),
          ),
        )
        .join(''),
    )
    if (added === undefined) throw new DefinedNameError('workbook.xml has no workbook element.')
    xml = added
  }
  return withoutEmptyWorkbookChild(xml, 'definedNames')
}

/// `_xlnm.*` built-ins and hidden names: the editor never models them, so
/// every save keeps them verbatim. That is also what lets a duplicated sheet
/// carry its own clones of them (xlsx-sheets): no later save drops a clone.
export function isUnmodeledDefinedName(element: {
  readonly name: string
  readonly hidden: boolean
}): boolean {
  return element.name.startsWith('_xlnm') || element.hidden
}
