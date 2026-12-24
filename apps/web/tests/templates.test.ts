// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fileKind, isTemplate } from '../src/file-kind'
import { asDocument, fromTemplate } from '../src/templates'

const blank = new Uint8Array(readFileSync(resolve(__dirname, '../../../fixtures/blank/blank.pptx')))
const PRESENTATION = 'presentationml.presentation.main+xml'
const TEMPLATE = 'presentationml.template.main+xml'

/** blank.pptx with its main part declared as a template */
function potx(): Uint8Array {
  const parts = unzipSync(blank)
  parts['[Content_Types].xml'] = strToU8(
    strFromU8(parts['[Content_Types].xml']!).replace(PRESENTATION, TEMPLATE),
  )
  return zipSync(parts)
}

describe('templates open as new documents', () => {
  it('a .potx becomes an unnamed-looking .pptx with a presentation content type', async () => {
    expect(isTemplate('Brand.POTX')).toBe(true)
    expect(isTemplate('Deck.pptx')).toBe(false)
    const file = { id: 'a', name: 'Brand.potx', bytes: potx(), mimeType: '', lastModified: 1 }
    const doc = await fromTemplate(file)
    expect(doc.name).toBe('Brand.pptx')
    expect(doc.id).not.toBe('a')
    const types = strFromU8(unzipSync(doc.bytes)['[Content_Types].xml']!)
    expect(types).toContain(PRESENTATION)
    expect(types).not.toContain(TEMPLATE)
  })

  it('a template with a password becomes a new document still under it', async () => {
    const book = resolve(__dirname, '../../../e2e/fixtures/protected/book.xlsx')
    const bytes = new Uint8Array(readFileSync(book))
    const file = { id: 'a', name: 'Budget.xltx', bytes, mimeType: '', lastModified: 1 }
    const doc = await fromTemplate(file)
    expect(doc).toMatchObject({ name: 'Budget.xlsx', bytes })
    expect(doc.id).not.toBe('a')
  })

  it("a template's package is made a document's by its content type, any other left alone", async () => {
    const types = strFromU8(unzipSync(await asDocument(potx()))['[Content_Types].xml']!)
    expect(types).toContain(PRESENTATION)
    expect(types).not.toContain(TEMPLATE)
    expect(await asDocument(blank)).toBe(blank)
  })

  it("a template under Excel's own password opens as any other", async () => {
    const book = resolve(__dirname, '../../../e2e/fixtures/protected/excel-own.xlsx')
    const bytes = new Uint8Array(readFileSync(book))
    const file = { id: 'a', name: 'Budget.xltx', bytes, mimeType: '', lastModified: 1 }
    const doc = await fromTemplate(file)
    expect(doc.name).toBe('Budget.xlsx')
    expect(Object.keys(unzipSync(doc.bytes))).toContain('xl/workbook.xml')
  })

  it('a template whose part inflates past its declared size is refused before unzipping', async () => {
    const parts = unzipSync(potx())
    const name = 'ppt/media/bomb.bin'
    parts[name] = new Uint8Array(4 * 1024 * 1024)
    const bytes = zipSync(parts, { level: 9 })
    // the central directory claims 300 bytes for megabytes of zeros
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const central = Buffer.from(bytes).lastIndexOf(Buffer.from(name)) - 46
    view.setUint32(central + 24, 300, true)
    const file = { id: 'a', name: 'Bomb.potx', bytes, mimeType: '', lastModified: 1 }
    await expect(fromTemplate(file)).rejects.toThrow(/zip rejected/)
  })

  it('a .ppsm or .potm opens as a new .pptm, its macros kept, or as a .pptx without any', async () => {
    for (const [ext, from, vba] of [
      ['ppsm', 'slideshow', true],
      ['potm', 'template', true],
      ['ppsm', 'slideshow', false],
      ['potm', 'template', false],
    ] as const) {
      const parts = unzipSync(blank)
      if (vba) parts['ppt/vbaProject.bin'] = new Uint8Array([1, 2, 3])
      parts['[Content_Types].xml'] = strToU8(
        strFromU8(parts['[Content_Types].xml']!).replace(
          `application/vnd.openxmlformats-officedocument.${PRESENTATION}`,
          `application/vnd.ms-powerpoint.${from}.macroEnabled.main+xml`,
        ),
      )
      const name = `Show.${ext}`
      expect(isTemplate(name)).toBe(true)
      const doc = await fromTemplate({
        id: 'a',
        name,
        bytes: zipSync(parts),
        mimeType: '',
        lastModified: 1,
      })
      const opened = unzipSync(doc.bytes)
      const types = strFromU8(opened['[Content_Types].xml']!)
      if (vba) {
        expect(doc.name).toBe('Show.pptm')
        expect(doc.mimeType).toBe('application/vnd.ms-powerpoint.presentation.macroEnabled.12')
        expect(types).toContain('application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml')
        expect(opened['ppt/vbaProject.bin']).toEqual(new Uint8Array([1, 2, 3]))
      } else {
        expect(doc.name).toBe('Show.pptx')
        expect(types).toContain(`application/vnd.openxmlformats-officedocument.${PRESENTATION}`)
        expect(types).not.toContain('macroEnabled')
      }
    }
  })

  it('PowerPoint and Excel variants route to their editors', () => {
    for (const name of ['a.pptm', 'a.ppsx', 'a.potx', 'a.ppsm', 'a.potm'])
      expect(fileKind(name)).toBe('slides')
    for (const name of ['a.xltx', 'a.xltm']) expect(fileKind(name)).toBe('sheets')
  })
})
