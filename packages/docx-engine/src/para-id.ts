// SPDX-License-Identifier: Apache-2.0
// An edited paragraph keeps its w14:paraId (docs/spec/gladdoc.md, Engine): the paragraph the
// editor regenerates takes the id of the paragraph it replaces, as long as the part declares
// the w14 namespace and no other paragraph of the saved body has that id.

const PARA_ID = /^<w:p\b[^>]*?\sw14:paraId="([0-9A-Fa-f]{8})"/

/** the w14:paraId of the first paragraph of an element's XML (inside an sdt or not) */
function paraIdOf(xml: string): string | undefined {
  const at = xml.search(/<w:p[\s>]/)
  return at < 0 ? undefined : PARA_ID.exec(xml.slice(at))?.[1]
}

/**
 * A function that gives a regenerated paragraph (`<w:p>…`) the w14:paraId of the original
 * element `docxIndex`; ids of the paragraphs kept as they are, and ids given once, are not
 * given again.
 */
export function paraIdKeeper(
  documentXml: string,
  elements: readonly { start: number; end: number }[],
  finalBlocks: readonly { kind: string; docxIndex?: number }[],
): (xml: string, docxIndex: number | undefined) => string {
  const root = /<w:document\b[^>]*>/.exec(documentXml)?.[0] ?? ''
  if (!root.includes('xmlns:w14=')) return (xml) => xml
  const slice = (i: number) => {
    const el = elements[i]
    return el ? documentXml.slice(el.start, el.end) : ''
  }
  const used = new Set<string>()
  for (const fb of finalBlocks)
    if (fb.kind === 'original' && fb.docxIndex !== undefined)
      for (const m of slice(fb.docxIndex).matchAll(/\sw14:paraId="([0-9A-Fa-f]{8})"/g))
        used.add(m[1]!.toUpperCase())
  return (xml, docxIndex) => {
    if (docxIndex === undefined || !/^<w:p[\s>]/.test(xml) || PARA_ID.test(xml)) return xml
    const id = paraIdOf(slice(docxIndex))?.toUpperCase()
    if (!id || used.has(id)) return xml
    used.add(id)
    return `<w:p w14:paraId="${id}"` + xml.slice(4)
  }
}
