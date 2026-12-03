// SPDX-License-Identifier: Apache-2.0
// The picture's Info (docs/spec/image-editor.md, AI › document; Formats › Info;
// docs/spec/document-info.md, Agents): the shared setDocumentInfo op and the PNG chunks.
import { describe, expect, it } from 'vitest'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { PictureDoc } from '../src/doc'
import { applyImageOps, imageOpCatalogBody, readImage } from '../src/agent'
import { readPngInfo, withPngInfo } from '../src/formats/png-info'
import { solid } from './harness'

const picture = () => new PictureDoc(4, 3, solid(4, 3, [0, 0, 255, 255]))

describe('the picture Info', () => {
  it('image_apply setDocumentInfo is one undo step and image_read shows it', async () => {
    const doc = picture()
    const entry = imageOpCatalogBody().ops.find((e) => e.op === 'setDocumentInfo')!
    expect(entry.group).toBe('document')
    expect(Object.keys(entry.schema!.properties!)).toEqual([
      'op',
      'title',
      'description',
      'authors',
      'license',
      'licenseText',
      'source',
    ])
    const result = await applyImageOps(doc, [
      { op: 'setDocumentInfo', title: 'Harbour', authors: [{ name: 'Ada' }], license: 'CC0-1.0' },
    ])
    expect(result).toMatchObject({ changed: true })
    expect(doc.info).toEqual({ title: 'Harbour', authors: [{ name: 'Ada' }], license: 'CC0-1.0' })
    expect(doc.dirty).toBe(true)
    expect(doc.history.steps).toHaveLength(1)
    expect(readImage(doc)).toContain(
      'Info: {"title":"Harbour","authors":[{"name":"Ada"}],"license":"CC0-1.0"}',
    )
    // a later batch sets one field and removes another, the others stay
    await applyImageOps(doc, [{ op: 'setDocumentInfo', title: '', source: 'https://example.org' }])
    expect(doc.info).toEqual({
      authors: [{ name: 'Ada' }],
      license: 'CC0-1.0',
      source: 'https://example.org',
    })
    doc.undo()
    expect(doc.info?.title).toBe('Harbour')
    doc.undo()
    expect(doc.info).toBeUndefined()
    expect(doc.dirty).toBe(false)
    expect(readImage(doc)).not.toContain('Info:')
    doc.redo()
    expect(doc.info?.title).toBe('Harbour')
  })

  it('a field a PNG cannot hold and a malformed value are refused, nothing changes', async () => {
    const doc = picture()
    const keywords = await applyImageOps(doc, [{ op: 'setDocumentInfo', keywords: ['sea'] }])
    expect(keywords).toMatchObject({ failure: { index: 0, reason: 'unknown_field' } })
    expect(JSON.stringify(keywords)).toContain('a PNG cannot hold it')
    const bad = await applyImageOps(doc, [{ op: 'setDocumentInfo', license: 'MIT OR' }])
    expect(bad).toMatchObject({ failure: { index: 0, reason: 'op_rejected' } })
    expect(doc.info).toBeUndefined()
    expect(doc.history.steps).toHaveLength(0)
  })

  it('a PNG save carries the Info and opening it reads it back', () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    expect(withPngInfo(png, undefined)).toBe(png)
    expect(withPngInfo(png, {})).toBe(png)
    const info = {
      title: 'Hafen – 港',
      description: 'A harbour at dawn',
      authors: [{ name: 'Ada' }, { name: 'Bo', role: 'artist' }],
      licenseText: 'All rights reserved',
      source: 'https://example.org/harbour',
    }
    const saved = withPngInfo(png, info)
    // iTXt chunks right after IHDR (8 + 25 bytes), the image data untouched
    expect(String.fromCharCode(...saved.subarray(37, 41))).toBe('iTXt')
    expect(saved.subarray(saved.length - png.length + 33)).toEqual(png.subarray(33))
    expect(readPngInfo(saved)).toEqual({
      title: 'Hafen – 港',
      description: 'A harbour at dawn',
      authors: [{ name: 'Ada' }, { name: 'Bo' }],
      licenseText: 'All rights reserved',
      source: 'https://example.org/harbour',
    })
    // Copyright is the license when it is an SPDX expression
    expect(readPngInfo(withPngInfo(png, { license: 'CC-BY-4.0', licenseText: 'x' }))).toEqual({
      license: 'CC-BY-4.0',
    })
    expect(readPngInfo(png)).toBeUndefined()
    // another program's tEXt chunks read the same
    const text = pngChunk('tEXt', new TextEncoder().encode('Author\0Ada; Bo'))
    const other = concat([png.subarray(0, 33), text, png.subarray(33)])
    expect(readPngInfo(other)).toEqual({ authors: [{ name: 'Ada' }, { name: 'Bo' }] })
  })
})
