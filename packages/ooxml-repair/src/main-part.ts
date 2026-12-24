// SPDX-License-Identifier: Apache-2.0
/**
 * An Office package's main part as Office finds it: the package relationship's officeDocument
 * target (`/word/document.xml` without one), typed by its Override, else by the Default for its
 * extension. `types` and `rels` are the entries of `[Content_Types].xml` and `_rels/.rels`,
 * DOM elements or xml.ts's. Imports nothing, as Docs' first open loads it (shared-helpers.ts).
 */
export function mainPart<N>(
  types: readonly N[],
  rels: readonly N[],
  attr: (node: N, name: string) => string | null | undefined,
  resolve?: (relsPart: string, target: string) => string,
) {
  const rel = rels.find((node) => attr(node, 'Type')?.endsWith('/officeDocument'))
  const target = rel && attr(rel, 'Target')
  const path = `/${target && resolve ? resolve('_rels/.rels', target) : 'word/document.xml'}`
  const entry = (key: string, value: string) =>
    types.find((node) => attr(node, key)?.toLowerCase() === value.toLowerCase())
  const override = entry('PartName', path)
  const typed = override ?? entry('Extension', path.split('.').at(-1)!)
  return { path, override, contentType: typed && attr(typed, 'ContentType') }
}
