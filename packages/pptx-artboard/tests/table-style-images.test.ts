// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { XMLParser } from 'fast-xml-parser'
import {
  createDocument,
  createTable,
  parseGladOfficeFile,
  serializeDoc,
  type TableElement,
} from '@gladoffice/artboard/model'
import { solidPng } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
const image = solidPng(16, 9, [20, 240, 20])
const sourceId = 'rIdCellPic99'
async function fixture(kind: 'fills' | 'bullets') {
  const doc = createDocument({ width: 1920, height: 1080 })
  const table = createTable({ rows: 2, cols: 2 })
  table.rows[0]!.cells[0]!.text = 'Cell'
  doc.pages[0]!.elements = [table]
  const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
  const path = 'ppt/slides/slide1.xml'
  let xml = await zip.file(path)!.async('string')
  if (kind === 'fills')
    xml = xml.replace(
      /<a:tcPr\b[^>]*>[\s\S]*?<\/a:tcPr>/,
      `<a:tcPr><a:blipFill><a:blip r:embed="${sourceId}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></a:tcPr>`,
    )
  else
    xml = xml.replace(
      /<a:pPr\b[^>]*(?:\/>|>[\s\S]*?<\/a:pPr>)/,
      `<a:pPr><a:buBlip><a:blip r:embed="${sourceId}"/></a:buBlip></a:pPr>`,
    )
  zip.file(path, xml)
  const rels = 'ppt/slides/_rels/slide1.xml.rels'
  zip.file(
    rels,
    (await zip.file(rels)!.async('string')).replace(
      '</Relationships>',
      `<Relationship Id="${sourceId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/cell-image99.png"/></Relationships>`,
    ),
  )
  zip.file('ppt/media/cell-image99.png', image)
  const types = '[Content_Types].xml'
  zip.file(
    types,
    (await zip.file(types)!.async('string')).replace(
      '</Types>',
      '<Default Extension="png" ContentType="image/png"/></Types>',
    ),
  )
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  return bytes
}

async function expectImage(bytes: Uint8Array, kind: 'fills' | 'bullets') {
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const fragment = (
    kind === 'fills' ? /<a:blipFill>[\s\S]*?<\/a:blipFill>/ : /<a:buBlip>[\s\S]*?<\/a:buBlip>/
  ).exec(xml)?.[0]
  expect(fragment).toBeDefined()
  const id = /r:embed="([^"]+)"/.exec(fragment!)?.[1]
  expect(id).toBeDefined()
  const parsed = parser.parse(await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string'))
  const rels = [parsed.Relationships.Relationship].flat()
  const rel = rels.find((r: { Id: string }) => r.Id === id)
  expect(rel, `image relationship ${id}`).toBeDefined()
  expect(rel.Type).toMatch(/\/image$/)
  const target = new URL(
    rel.Target,
    'https://package.invalid/ppt/slides/slide1.xml',
  ).pathname.slice(1)
  expect(zip.file(target), `referenced image ${target}`).not.toBeNull()
  expect(await zip.file(target)!.async('uint8array')).toEqual(new Uint8Array(image))
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}

for (const kind of ['fills', 'bullets'] as const)
  for (const mode of ['fresh export', 'patch save'] as const)
    it(`retained table picture ${kind} resolve to their original bytes after ${mode}`, async () => {
      const bytes = await fixture(kind)
      const { doc, source } = await importPptx(bytes)
      const base = { bytes, source, snapshot: structuredClone(doc) }
      const table = doc.pages[0]!.elements[0] as TableElement
      expect(
        kind === 'fills'
          ? table.pptxStyle?.cells[0]?.[0]?.fillXml
          : table.pptxStyle?.cells[0]?.[0]?.textXml,
      ).toContain(sourceId)
      table.x += 40
      const out = mode === 'fresh export' ? await exportPptx(doc) : await savePptxOnto(doc, base)
      await expectImage(out.bytes, kind)
    })

it('table image resources survive an gladoffice metadata round trip', async () => {
  const { doc } = await importPptx(await fixture('fills'))
  const restored = parseGladOfficeFile(serializeDoc(doc))
  await expectImage((await exportPptx(restored)).bytes, 'fills')
})

it('retained custom style picture fills keep their own image relationships and bytes', async () => {
  const zip = await JSZip.loadAsync(await fixture('fills'))
  const id = '{CC22544A-7EE6-4342-B048-85BDC9FD1C3A}'
  zip.file(
    'ppt/slides/slide1.xml',
    (await zip.file('ppt/slides/slide1.xml')!.async('string')).replace(
      /<a:tableStyleId>[^<]*<\/a:tableStyleId>/,
      `<a:tableStyleId>${id}</a:tableStyleId>`,
    ),
  )
  zip.file(
    'ppt/tableStyles.xml',
    `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" def="${id}"><a:tblStyle styleId="${id}" styleName="Picture fill"><a:wholeTbl><a:tcStyle><a:fill><a:blipFill><a:blip r:embed="${sourceId}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></a:fill></a:tcStyle></a:wholeTbl></a:tblStyle></a:tblStyleLst>`,
  )
  zip.file(
    'ppt/_rels/tableStyles.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${sourceId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/style-image.png"/></Relationships>`,
  )
  const styleImage = solidPng(16, 9, [240, 20, 20])
  zip.file('ppt/media/style-image.png', styleImage)
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  const { doc } = await importPptx(bytes)
  const out = await exportPptx(doc)
  await expectImage(out.bytes, 'fills')
  const result = await JSZip.loadAsync(out.bytes)
  const styleXml = await result.file('ppt/tableStyles.xml')!.async('string')
  const rid = /r:embed="([^"]+)"/.exec(styleXml)?.[1]
  expect(rid).toBeDefined()
  const relXml = result.file('ppt/_rels/tableStyles.xml.rels')
  expect(relXml).not.toBeNull()
  const rels = [parser.parse(await relXml!.async('string')).Relationships.Relationship].flat()
  const rel = rels.find((r: { Id: string }) => r.Id === rid)
  expect(rel).toBeDefined()
  const path = new URL(rel.Target, 'https://package.invalid/ppt/tableStyles.xml').pathname.slice(1)
  expect(await result.file(path)!.async('uint8array')).toEqual(new Uint8Array(styleImage))
})

it('copied tables with colliding source image IDs retain their distinct resources', async () => {
  const bytes = await fixture('fills')
  const { doc } = await importPptx(bytes)
  const second = await JSZip.loadAsync(bytes)
  const different = solidPng(16, 9, [240, 20, 20])
  second.file('ppt/media/cell-image99.png', different)
  const other = await importPptx(await second.generateAsync({ type: 'uint8array' }))
  doc.pages[0]!.elements.push(other.doc.pages[0]!.elements[0]!)
  const out = await exportPptx(doc)
  const zip = await JSZip.loadAsync(out.bytes)
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const ids = [...xml.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1])
  expect(new Set(ids).size).toBe(2)
  const rels = [
    parser.parse(await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')).Relationships
      .Relationship,
  ].flat()
  const payloads = await Promise.all(
    ids.map(async (id) => {
      const rel = rels.find((r: { Id: string }) => r.Id === id)
      const path = new URL(
        rel.Target,
        'https://package.invalid/ppt/slides/slide1.xml',
      ).pathname.slice(1)
      return zip.file(path)!.async('uint8array')
    }),
  )
  expect(payloads).toEqual([new Uint8Array(image), new Uint8Array(different)])
})

it('missing table image metadata reports an image-source notice without dangling refs', async () => {
  const { doc } = await importPptx(await fixture('fills'))
  const table = doc.pages[0]!.elements[0] as TableElement
  table.pptxStyle!.images = {
    [sourceId]: {
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      data: 'invalid!',
      contentType: 'image/png',
      extension: 'png',
    },
  }
  const out = await exportPptx(doc)
  expect(out.notice).toContainEqual({
    page: 0,
    kind: 'image-source',
    element: table.name ?? table.id,
  })
  const zip = await JSZip.loadAsync(out.bytes)
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).not.toContain('r:embed=')
  if (xmllintAvailable()) expect(await validatePptx(out.bytes)).toEqual([])
})

it('external table picture links are preserved without fetching their targets', async () => {
  const zip = await JSZip.loadAsync(await fixture('fills'))
  const path = 'ppt/slides/slide1.xml'
  zip.file(
    path,
    (await zip.file(path)!.async('string')).replace(
      `r:embed="${sourceId}"`,
      `r:link="${sourceId}"`,
    ),
  )
  const relsPath = 'ppt/slides/_rels/slide1.xml.rels'
  zip.file(
    relsPath,
    (await zip.file(relsPath)!.async('string')).replace(
      'Target="../media/cell-image99.png"',
      'Target="https://example.invalid/picture.png" TargetMode="External"',
    ),
  )
  const { doc } = await importPptx(await zip.generateAsync({ type: 'uint8array' }))
  const out = await exportPptx(doc, {
    loadImage: async () => {
      throw new Error('external image fetch attempted')
    },
  })
  const result = await JSZip.loadAsync(out.bytes)
  const id = /r:link="([^"]+)"/.exec(await result.file(path)!.async('string'))?.[1]
  expect(id).toBeDefined()
  const rels = [
    parser.parse(await result.file(relsPath)!.async('string')).Relationships.Relationship,
  ].flat()
  expect(rels.find((r: { Id: string }) => r.Id === id)).toMatchObject({
    Target: 'https://example.invalid/picture.png',
    TargetMode: 'External',
  })
  expect(out.notice).toEqual([])
})
