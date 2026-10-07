// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib'
import {
  applySaveRequest,
  cropPagesBytes,
  extractPagesBytes,
  insertBlankPageBytes,
  mergePdfBytes,
  splitPdfBytes,
} from '../../src/web/save-pdf'
import { canDrawBrowserText } from '../../src/web/content'
import type { SavePdfRequest } from '../../src/shared/ipc'
const request = (overrides: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: 'browser:test',
  markups: [],
  drawings: [],
  stamps: [],
  formValues: [],
  ...overrides,
})
async function fixture() {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  doc.addPage([600, 800])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.getPage(0).drawText('Original searchable text', { x: 20, y: 350, font, size: 12 })
  const form = doc.getForm()
  const field = form.createTextField('name')
  field.addToPage(doc.getPage(0), { x: 20, y: 250, width: 200, height: 30 })
  return doc.save({ useObjectStreams: false })
}
function streams(doc: PDFDocument, pageIndex = 0) {
  const contents = doc.getPage(pageIndex).node.lookup(PDFName.of('Contents'))
  const list =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : [contents]
  return list
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode()))
    .join('\n')
}
describe('browser PDF byte engine', () => {
  it('keeps original page streams while adding editable annotations', async () => {
    const original = await fixture()
    const before = await PDFDocument.load(original)
    const result = await applySaveRequest(
      original,
      request({
        drawings: [
          {
            kind: 'note',
            pageIndex: 0,
            color: [1, 0, 0],
            at: [50, 60],
            contents: 'Saved in the browser',
          },
        ],
      }),
    )
    const doc = await PDFDocument.load(result.bytes)
    expect(streams(doc)).toBe(streams(before))
    expect(doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).size()).toBeGreaterThan(1)
    expect(result.skippedTextEdits).toEqual([])
  })
  it('writes form values and metadata without flattening the document', async () => {
    const result = await applySaveRequest(
      await fixture(),
      request({
        formValues: [{ name: 'name', kind: 'text', value: 'Ada' }],
        metadata: { title: 'Browser PDF' },
      }),
    )
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.getForm().getTextField('name').getText()).toBe('Ada')
    expect(doc.getTitle()).toBe('Browser PDF')
  })
  it('inserts searchable standard-font text and preserves original streams', async () => {
    const original = await fixture()
    const result = await applySaveRequest(
      original,
      request({
        textInserts: [
          {
            pageIndex: 0,
            origin: [20, 150],
            text: 'New browser text',
            fontSize: 14,
            color: [0, 0, 0],
          },
        ],
      }),
    )
    const doc = await PDFDocument.load(result.bytes)
    expect(streams(doc)).toContain('4E65772062726F777365722074657874')
    expect(streams(doc)).toContain('4F726967696E616C2073656172636861626C652074657874')
    expect(await canDrawBrowserText('Browser text')).toBe(true)
    expect(await canDrawBrowserText('漢字')).toBe(false)
  })
  it('fails before serialization for unsupported secure redaction or content rewrites', async () => {
    const original = await fixture()
    const copy = original.slice()
    await expect(
      applySaveRequest(
        original,
        request({ redactions: [{ pageIndex: 0, rect: [0, 0, 100, 100] }] }),
      ),
    ).rejects.toThrow('No bytes were changed')
    await expect(
      applySaveRequest(
        original,
        request({
          textEdits: [
            {
              pageIndex: 0,
              rect: [0, 0, 100, 100],
              oldText: 'Original',
              newText: 'Changed',
              fontSize: 12,
            },
          ],
        }),
      ),
    ).rejects.toThrow('No bytes were changed')
    expect(original).toEqual(copy)
  })
  it('deletes a matching annotation while retaining unrelated forms', async () => {
    const first = await applySaveRequest(
      await fixture(),
      request({
        markups: [
          {
            pageIndex: 0,
            type: 'highlight',
            color: [1, 1, 0],
            quads: [[20, 360, 100, 360, 20, 340, 100, 340]],
          },
        ],
      }),
    )
    const doc = await PDFDocument.load(first.bytes)
    const annotations = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    const index = annotations
      .asArray()
      .findIndex(
        (ref) =>
          doc.context.lookup(ref, PDFDict).lookup(PDFName.of('Subtype'), PDFName).asString() ===
          '/Highlight',
      )
    const dict = annotations.lookup(index, PDFDict)
    const rect = dict
      .lookup(PDFName.of('Rect'), PDFArray)
      .asArray()
      .map((n) => (n as PDFNumber).asNumber()) as [number, number, number, number]
    const result = await applySaveRequest(
      first.bytes,
      request({ annotDeletes: [{ pageIndex: 0, objNum: 0, subtype: 'highlight', rect }] }),
    )
    const reopened = await PDFDocument.load(result.bytes)
    expect(reopened.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).size()).toBe(1)
    expect(reopened.getForm().getTextField('name')).toBeDefined()
  })
  it('reorders/deletes/rotates pages using genuine PDF pages', async () => {
    const result = await applySaveRequest(
      await fixture(),
      request({ rotations: [{ pageIndex: 1, delta: 90 }], deletedPages: [0], pageOrder: [1] }),
    )
    const doc = await PDFDocument.load(result.bytes)
    expect(doc.getPageCount()).toBe(1)
    expect(doc.getPage(0).getWidth()).toBe(600)
    expect(doc.getPage(0).getRotation().angle).toBe(90)
  })
  it('extracts, inserts, splits, merges and crops in memory', async () => {
    const original = await fixture()
    const extracted = await extractPagesBytes(original, [1])
    expect((await PDFDocument.load(extracted)).getPage(0).getWidth()).toBe(600)
    const inserted = await insertBlankPageBytes(original, 0)
    expect((await PDFDocument.load(inserted)).getPageCount()).toBe(3)
    const split = await splitPdfBytes(original, 1)
    expect(split).toHaveLength(2)
    const merged = await mergePdfBytes(split[0]!, [split[1]!])
    expect(merged.appended).toBe(1)
    const cropped = await PDFDocument.load(
      await cropPagesBytes(original, [0], { l: 0.1, t: 0.1, r: 0.9, b: 0.9 }),
    )
    expect(cropped.getPage(0).getCropBox()).toEqual({
      x: 30,
      y: 39.99999999999999,
      width: 240,
      height: 320,
    })
  })
})
