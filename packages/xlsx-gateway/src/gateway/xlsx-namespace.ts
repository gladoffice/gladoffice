// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// OpenXML SDK-family producers bind the spreadsheetml namespace to a prefix
/// (<x:workbook><x:sheets>...), invisible to the text-based patch pipeline's
/// unprefixed element patterns. Parts are normalized at read time instead:
/// the prefix is stripped and re-declared as the default namespace. Only
/// parts the planner rewrites reach the file, so untouched entries keep
/// their bytes; anything ambiguous returns the input unchanged (the save
/// then fails exactly as it did before this pass existed).
import { readXmlTags, startTagText, xmlTags, XmlUnreadable } from '@gladoffice/platform/xml-tag'
import { NonCanonicalPart } from '../glad/canonical-xml'

const NORMALIZABLE_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://schemas.openxmlformats.org/package/2006/relationships',
  'http://schemas.openxmlformats.org/package/2006/content-types',
])

const SPREADSHEETML_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE_RELATIONSHIPS_NAMESPACE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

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
