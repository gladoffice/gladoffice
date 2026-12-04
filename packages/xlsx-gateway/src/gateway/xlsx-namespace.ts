// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// OpenXML SDK-family producers bind the spreadsheetml namespace to a prefix
/// (<x:workbook><x:sheets>...), invisible to the text-based patch pipeline's
/// unprefixed element patterns. Parts are normalized at read time instead:
/// the prefix is stripped and re-declared as the default namespace. Only
/// parts the planner rewrites reach the file, so untouched entries keep
/// their bytes; anything ambiguous returns the input unchanged (the save
/// then fails exactly as it did before this pass existed).
import { readXmlTags, rewriteStartTag } from '@gladoffice/platform/xml-tag'

const NORMALIZABLE_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://schemas.openxmlformats.org/package/2006/relationships',
  'http://schemas.openxmlformats.org/package/2006/content-types',
])

export const SPREADSHEETML_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE_RELATIONSHIPS_NAMESPACE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/// Root start tag; the quote alternation keeps '>' inside attribute values
/// (legal in XML) from ending the match early.
const ROOT_START_TAG = /<(?![?!])(?:[^>"']|"[^"]*"|'[^']*')*?\/?>/

/// Elements the pipeline appends carry r:-prefixed attributes; some
/// producers bind r on individual elements only, so the host root gets the
/// conventional binding before such an element is inserted.
export function ensureRelationshipNamespace(partXml: string): string {
  const root = ROOT_START_TAG.exec(partXml)?.[0]
  if (!root || /\bxmlns:r\s*=/.test(root)) return partXml
  const bound = root.replace(/^<([^\s/>]+)/, `<$1 xmlns:r="${OFFICE_RELATIONSHIPS_NAMESPACE}"`)
  // function replacer: a "$" inside the root tag's attribute values must not
  // be read as a String.replace pattern
  return partXml.replace(root, () => bound)
}

export function normalizeOoxmlPartPrefix(xml: string): string {
  // GladOffice: the prefix is resolved by its bindings, read with the tag reader
  // (@gladoffice/platform/xml-tag: either quote style, references decoded); a part where
  // any element of the namespace is not written with the root's own prefix, or the prefix
  // or the default namespace is bound anywhere else, is left as it is.
  const root = /<(?![?!])([^\s/>]+)/.exec(xml)?.[1]
  const colon = root?.indexOf(':') ?? -1
  if (root === undefined || colon <= 0) return xml
  const prefix = root.slice(0, colon)
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(prefix)) return xml
  // Sections where plain text substitution could corrupt content.
  if (xml.includes('<![CDATA[') || xml.includes('<!--')) return xml
  const tags = readXmlTags(xml)
  const rootTag = tags?.[0]
  const uri = rootTag?.namespace
  if (!tags || !rootTag || uri === undefined || !NORMALIZABLE_NAMESPACES.has(uri)) return xml
  for (const tag of tags) {
    if (tag.kind !== 'start') continue
    // the namespace written with another prefix, or none, would stay out of the patterns
    if (tag.namespace === uri && tag.prefix !== prefix) return xml
    for (const attribute of tag.attributes) {
      // an existing default binding would capture the de-prefixed elements
      if (attribute.name === 'xmlns') return xml
      // the prefix rebound to another namespace deeper in the tree
      if (attribute.name === `xmlns:${prefix}` && attribute.value !== uri) return xml
    }
  }
  const stripped = xml.replaceAll(`<${prefix}:`, '<').replaceAll(`</${prefix}:`, '</')
  // Attributes may still use the prefix; keep its binding alongside then.
  const keepsPrefix = new RegExp(`\\s${prefix}:[^\\s=]+\\s*=`).test(stripped)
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
  // the root start tag rewritten alone, read as a self-closing element
  const found = ROOT_START_TAG.exec(stripped)
  if (!found) return xml
  const selfClosing = found[0].endsWith('/>')
  const alone = selfClosing ? found[0] : `${found[0].slice(0, -1)}/>`
  const start = readXmlTags(alone)?.[0]
  if (!start) return xml
  const rewritten = rewriteStartTag(alone, start, changes)
  const tag = selfClosing ? rewritten : `${rewritten.slice(0, -2)}>`
  return stripped.slice(0, found.index) + tag + stripped.slice(found.index + found[0].length)
}
