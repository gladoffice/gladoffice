// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { vi } from 'vitest'
import { faceLoader, subsetter } from '../src'

const repo = resolve(import.meta.dirname, '../../..')
/** faces from the repository's files, by the file name in the URL */
const files: Record<string, string> = {
  'Carlito-Regular': 'packages/ui/src/fonts/Carlito-Regular.ttf',
  'LiberationSans-Regular': 'packages/ui/src/fonts/LiberationSans-Regular.ttf',
  'NotoSansSC-Test': 'apps/pdf/tests/fixtures/fonts/NotoSansSC-Test.ttf',
}
export const localLoader = faceLoader(async (url) => {
  const key = Object.keys(files).find((k) => url.includes(k))
  return key ? new Uint8Array(readFileSync(resolve(repo, files[key]!))) : null
})
// not `subsetWasmUrl`: under jsdom a module's URL is not a file: URL
export const subset = subsetter(async () =>
  readFileSync(resolve(repo, 'node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm')),
)

export async function pdfText(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // a copy: pdf.js takes the buffer it is given
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const page = await doc.getPage(1)
  const content = await page.getTextContent()
  return content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
}

/** A page's content stream operators, as text. */
export async function pageOperators(bytes: Uint8Array, page = 0): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  const contents = doc.getPage(page).node.Contents()
  const streams = contents && 'asArray' in contents ? contents.asArray() : [contents]
  return streams
    .map((ref) => doc.context.lookup(ref))
    .filter((s) => s instanceof PDFRawStream)
    .map((s) => new TextDecoder().decode(decodePDFRawStream(s as PDFRawStream).decode()))
    .join('\n')
}

/** `data-rect="x,y,w,h"` as the element's layout box. */
function rectOf(element: Element | null): DOMRect {
  const [x, y, width, height] = (element?.getAttribute('data-rect') ?? '0,0,0,0')
    .split(',')
    .map(Number) as [number, number, number, number]
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect
}

/** jsdom has no layout: element boxes come from `data-rect`, every character 10 px wide
 *  from its element's left edge. */
export function layOut(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rectOf(this)
  })
  Range.prototype.getClientRects = function (this: Range) {
    const box = rectOf(this.startContainer.parentElement)
    const left = box.left + this.startOffset * 10
    const rect = { ...box, x: left, left, width: 10, right: left + 10 }
    return [rect] as unknown as DOMRectList
  }
}
