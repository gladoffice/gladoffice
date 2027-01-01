// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 19: the picture or texture behind every page
// (corpus background_-_texture: a 128 px JPEG at 75 dpi is a tile of 163.8 px in Word's PDF).
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, readPageColor, saveDocx, type SaveBlock } from '../src/index'
import { pagePictureOf } from '../src/glad/page-picture'
import { buildDocx, TINY_PNG_BASE64 } from './helpers/build-docx'

const withBackground = async (type: string) => {
  const zip = await JSZip.loadAsync(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
      withImage: true,
      docRootExtraAttrs:
        'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"',
    }),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const background =
    '<w:background w:color="CCECFF"><v:background id="_x0000_s1025" fillcolor="#ccecff">' +
    `<v:fill r:id="rId10" o:title="Blue tissue paper" type="${type}"/></v:background></w:background>`
  zip.file(
    'word/document.xml',
    xml.replace(/<w:document[^>]*>/, (open) => open + background),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

it('the picture of the page background is read, a pattern is not', async () => {
  for (const type of ['tile', 'frame']) {
    const parsed = await parseDocx(await withBackground(type))
    expect(parsed.pagePicture).toEqual({ src: `data:image/png;base64,${TINY_PNG_BASE64}` })
    expect(readPageColor(parsed)).toBe('CCECFF')
  }
  expect((await parseDocx(await withBackground('pattern'))).pagePicture).toBeUndefined()
})

it('a page colour takes the place of the picture, and an edit keeps it', async () => {
  const parsed = await parseDocx(await withBackground('tile'))
  const edited: SaveBlock[] = [
    { kind: 'generated', block: { type: 'paragraph', runs: [{ text: 'edited' }] } },
  ]
  expect((await parseDocx(await saveDocx(parsed, edited))).pagePicture).toEqual(parsed.pagePicture)
  const coloured = await parseDocx(await saveDocx(parsed, edited, { pageColor: 'FFF2CC' }))
  expect(coloured.pagePicture).toBeUndefined()
})

it('a tile is as wide as the picture at its own resolution', () => {
  const png = Buffer.from(TINY_PNG_BASE64, 'base64')
  const phys = Buffer.alloc(21)
  phys.writeUInt32BE(9, 0)
  phys.write('pHYs', 4, 'latin1')
  phys.writeUInt32BE(2953, 8)
  phys.writeUInt32BE(2953, 12)
  phys[16] = 1
  const wide = Buffer.concat([png.subarray(0, 33), phys, png.subarray(33)])
  wide.writeUInt32BE(128, 16)
  const url = (bytes: Buffer, type: string) =>
    `data:image/${type};base64,${bytes.toString('base64')}`
  const texture = (src: string) => pagePictureOf(src, true)
  expect(texture(url(wide, 'png'))?.widthPx).toBeCloseTo(163.8, 1)
  // a picture is drawn a pixel a pixel
  expect(pagePictureOf(url(wide, 'png'), false)).toEqual({ src: url(wide, 'png') })

  // JFIF at 75 dpi, a quantisation table, then the frame header: 64 high, 128 wide
  const jpeg = (unit: number) =>
    Buffer.from(
      `ffd8ffe000104a464946000101${unit ? '01' : '00'}004b004b0000` +
        'ffdb000400ff' +
        'ffc0000b080040008001011100ffd9',
      'hex',
    )
  expect(texture(url(jpeg(1), 'jpeg'))?.widthPx).toBeCloseTo(163.84, 2)
  expect(texture(url(jpeg(0), 'jpeg'))).toEqual({ src: url(jpeg(0), 'jpeg') })
  // a file cut short is only a picture without a size
  expect(texture(url(jpeg(1).subarray(0, 22), 'jpeg'))?.widthPx).toBeUndefined()
  expect(pagePictureOf(null, true)).toBeUndefined()
})
