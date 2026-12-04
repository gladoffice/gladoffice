// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// OpenXML SDK-family producers bind the spreadsheetml namespace to a prefix
/// (<x:workbook><x:sheets>...), invisible to the text-based patch pipeline's
/// unprefixed element patterns. Parts are normalized at read time instead:
/// the prefix is stripped and re-declared as the default namespace. Only
/// parts the planner rewrites reach the file, so untouched entries keep
/// their bytes; anything ambiguous returns the input unchanged (the save
/// then fails exactly as it did before this pass existed).

import { rootStartTag, tagAttributes } from '@gladoffice/ooxml-repair/opc'

const NORMALIZABLE_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://schemas.openxmlformats.org/package/2006/relationships',
  'http://schemas.openxmlformats.org/package/2006/content-types',
])

const SPREADSHEETML_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE_RELATIONSHIPS_NAMESPACE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/// Root start tag; the quote alternation keeps '>' inside attribute values
/// (legal in XML) from ending the match early.
const ROOT_START_TAG = /<(?![?!])(?:[^>"']|"[^"]*"|'[^']*')*?\/?>/

/// Elements the pipeline appends carry r:-prefixed attributes; some
/// producers bind r on individual elements only, so the host root gets the
/// conventional binding before such an element is inserted.
/// The root is the parser's (comments and declarations before it skipped, so markup inside
/// a leading comment is never taken for it), and the declaration is set on its real tag.
export function ensureRelationshipNamespace(partXml: string, prefix = 'r'): string {
  const root = rootStartTag(partXml)
  if (!root) return partXml
  const tag = partXml.slice(root.start, root.end)
  if (tagAttributes(tag).has(`xmlns:${prefix}`)) return partXml
  // right after the element name, as before
  const bound = tag.replace(
    /^<[^\s/>]+/,
    (name) => `${name} xmlns:${prefix}="${OFFICE_RELATIONSHIPS_NAMESPACE}"`,
  )
  return partXml.slice(0, root.start) + bound + partXml.slice(root.end)
}

export function normalizeOoxmlPartPrefix(xml: string): string {
  const root = /<(?![?!])([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)\/?>/.exec(xml)
  if (!root?.[1]) return xml
  const colon = root[1].indexOf(':')
  if (colon <= 0) return xml
  const prefix = root[1].slice(0, colon)
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) return xml

  const rootTag = root[0]
  // either quote: xmlns:x='…' declares as xmlns:x="…" does
  const declarationPattern = new RegExp(`xmlns:${prefix}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
  const declaration = declarationPattern.exec(rootTag)
  const uri = declaration?.[1] ?? declaration?.[2]
  if (declaration === null || uri === undefined || !NORMALIZABLE_NAMESPACES.has(uri)) return xml

  // Sections where plain text substitution could corrupt content.
  if (xml.includes('<![CDATA[') || xml.includes('<!--')) return xml
  // An existing default binding would capture the de-prefixed elements.
  if (/\sxmlns\s*=\s*["']/.test(xml)) return xml
  // The prefix rebound to another namespace deeper in the tree.
  for (const other of xml.matchAll(
    new RegExp(`\\sxmlns:${prefix}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g'),
  )) {
    if ((other[1] ?? other[2]) !== uri) return xml
  }

  const stripped = xml.replaceAll(`<${prefix}:`, '<').replaceAll(`</${prefix}:`, '</')
  // Attributes may still use the prefix; keep its binding alongside then.
  const bindings = new RegExp(`\\s${prefix}:`).test(stripped)
    ? `xmlns="${uri}" ${declaration[0]}`
    : `xmlns="${uri}"`
  let result = stripped.replace(declaration[0], bindings)

  // The pipeline appends elements carrying r:-prefixed attributes (new
  // <sheet r:id=...>); these producers bind r per element, not on the root,
  // so a root-level binding keeps such additions well-formed.
  if (
    uri === SPREADSHEETML_NAMESPACE &&
    !/xmlns:r\s*=\s*["']/.test(ROOT_START_TAG.exec(result)?.[0] ?? '') &&
    [...result.matchAll(/\sxmlns:r\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].every(
      (other) => (other[1] ?? other[2]) === OFFICE_RELATIONSHIPS_NAMESPACE,
    )
  ) {
    result = result.replace(
      `xmlns="${uri}"`,
      `xmlns="${uri}" xmlns:r="${OFFICE_RELATIONSHIPS_NAMESPACE}"`,
    )
  }
  return result
}
