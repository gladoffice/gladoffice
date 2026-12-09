// SPDX-License-Identifier: Apache-2.0
// Test fixtures built in code: small XPS packages (fflate) and a fake fixed-page document.
import { strToU8, zipSync } from 'fflate'
import type { PagedDocument } from '../src/paged'

const RELS = (target: string, ns = 'http://schemas.microsoft.com/xps/2005/06') =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="${ns}/fixedrepresentation" Target="${target}"/></Relationships>`

const XPS_NS = 'http://schemas.microsoft.com/xps/2005/06'
export const OXPS_NS = 'http://schemas.openxps.org/oxps/v1.0'

/** a FixedPage of 816 × 1056 with `body` inside */
export const fixedPage = (body: string, ns = XPS_NS, size = 'Width="816" Height="1056"') =>
  `<FixedPage xmlns="${ns}" xmlns:x="http://schemas.microsoft.com/xps/2005/06/resourcedictionary-key" ${size} xml:lang="en-US">${body}</FixedPage>`

/**
 * An XPS package: `pages` are FixedPage markups, `extra` more parts by name. With
 * `interleave`, the first page is stored as three `[n].piece` parts. `store` writes the parts
 * uncompressed: fflate deflates 10,000 empty parts in about a second, past a 5 s limit at load.
 */
export function xps(
  pages: string[],
  options: {
    extra?: Record<string, Uint8Array>
    interleave?: boolean
    ns?: string
    store?: boolean
  } = {},
): Uint8Array {
  const ns = options.ns ?? XPS_NS
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="fpage" ContentType="application/vnd.ms-package.xps-fixedpage+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(RELS('/FixedDocSeq.fdseq', ns === XPS_NS ? XPS_NS : OXPS_NS)),
    'FixedDocSeq.fdseq': strToU8(
      `<FixedDocumentSequence xmlns="${ns}"><DocumentReference Source="Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`,
    ),
    'Documents/1/FixedDoc.fdoc': strToU8(
      `<FixedDocument xmlns="${ns}">${pages
        .map((_, i) => `<PageContent Source="Pages/${i + 1}.fpage"/>`)
        .join('')}</FixedDocument>`,
    ),
    ...options.extra,
  }
  pages.forEach((markup, i) => {
    const name = `Documents/1/Pages/${i + 1}.fpage`
    const bytes = strToU8(markup)
    if (options.interleave && i === 0) {
      const third = Math.ceil(bytes.length / 3)
      files[`${name}/[0].piece`] = bytes.slice(0, third)
      files[`${name}/[1].piece`] = bytes.slice(third, 2 * third)
      files[`${name}/[2].last.piece`] = bytes.slice(2 * third)
    } else files[name] = bytes
  })
  return zipSync(files, options.store ? { level: 0 } : {})
}

/** a fake document of solid pages; it records what is drawn and freed */
export function fakeDocument(count: number, size = { width: 800, height: 1000 }) {
  const drawn = new Set<number>()
  const doc: PagedDocument & { drawn: Set<number> } = {
    format: 'djvu',
    pageCount: count,
    drawn,
    pageSize: () => size,
    async draw(index, box) {
      const canvas = document.createElement('canvas')
      box.append(canvas)
      drawn.add(index)
      return () => {
        canvas.remove()
        drawn.delete(index)
      }
    },
    async raster(index) {
      const width = 20
      const height = 25
      const data = new Uint8ClampedArray(width * height * 4)
      for (let i = 0; i < data.length; i += 4) data.set([index * 40, 100, 200, 255], i)
      return { width, height, data, dpi: 150 }
    },
    text: async (index) => (index === 1 ? `Text of page ${index + 1}` : ''),
    close() {},
  }
  return doc
}
