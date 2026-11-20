// SPDX-License-Identifier: Apache-2.0
// A deck as Slides' Project file in Node (docs/spec/conversions.md, Headless exports, Designs
// and decks): the Slides import, the decorations the editor infers, the app's .glad writer.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile } from '@gladoffice/artboard/export/gladoffice-file'
import { fillDeco } from '@gladoffice/artboard/utils/deco'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/types'
import { importPptx } from '@gladoffice/pptx-artboard/import'
import { BUSINESS_DECK, deckAs, run, tempDir } from './helpers'

/** what a page holds, without the ids the import makes up afresh each time */
const shape = (doc: ArtboardDocument) => ({
  name: doc.name,
  kind: doc.kind,
  size: [doc.width, doc.height],
  pages: doc.pages.map((page) =>
    page.elements.map((el: CanvasElement) => ({
      type: el.type,
      deco: el.deco,
      box: [el.x, el.y, el.width, el.height],
      text: 'text' in el ? el.text : undefined,
    })),
  ),
})

async function toGlad(source: string, dir: string) {
  const out = join(dir, 'out.glad')
  const r = await run(['convert', source, '--to', 'glad', '--out', out, '--force', '--json'])
  return { r, out }
}

describe('convert a deck to a .glad project file', () => {
  it('convert pptx→glad writes the deck the Slides import makes, with its decorations inferred', async () => {
    const dir = tempDir()
    const { r, out } = await toGlad(BUSINESS_DECK, dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ format: 'glad', kind: 'deck', pages: 5 })
    expect(r.json().warnings ?? []).toEqual([])
    const written = parseGladOfficeFile(readFileSync(out, 'utf8'))
    // the app's Project file: importPptx named after the file, then fillDeco (artboard island)
    const { doc } = await importPptx(new Uint8Array(readFileSync(BUSINESS_DECK)), {
      name: '01_standard_business',
    })
    fillDeco(doc)
    expect(shape(written)).toEqual(shape(doc))
    expect(JSON.parse(readFileSync(out, 'utf8')).schema).toEqual(expect.any(Number))
  })

  it('convert pptm, ppsx and potx→glad open as a pptx', async () => {
    const dir = tempDir()
    for (const ext of ['pptm', 'ppsx', 'potx'] as const) {
      const { r, out } = await toGlad(deckAs(ext, dir), dir)
      expect(r.code, `${ext}: ${r.stdout}`).toBe(0)
      const doc = parseGladOfficeFile(readFileSync(out, 'utf8'))
      expect([doc.kind, doc.pages.length, doc.name]).toEqual(['deck', 5, 'deck'])
    }
  })

  it('convert pptx→glad warns about a metafile picture it cannot convert', async () => {
    const dir = tempDir()
    // the business deck with an EMF logo on its slide master (pptx-artboard masters.test.ts)
    const zip = unzipSync(new Uint8Array(readFileSync(BUSINESS_DECK)))
    zip['ppt/media/logo.emf'] = new Uint8Array([1, 0, 0, 0, 0x6c, 0, 0, 0])
    const rels = 'ppt/slideMasters/_rels/slideMaster1.xml.rels'
    zip[rels] = strToU8(
      strFromU8(zip[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.emf"/></Relationships>',
      ),
    )
    const master = 'ppt/slideMasters/slideMaster1.xml'
    zip[master] = strToU8(
      strFromU8(zip[master]!).replace(
        '</p:grpSpPr>',
        '</p:grpSpPr><p:pic><p:nvPicPr><p:cNvPr id="99" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
      ),
    )
    const deck = join(dir, 'logo.pptx')
    writeFileSync(deck, zipSync(zip))
    const { r } = await toGlad(deck, dir)
    expect(r.code, r.stdout).toBe(0)
    const warning = r.json().warnings.find(
      (w: { code: string }) => w.code === 'pictures_not_converted',
    )
    expect(warning.message).toMatch(/^\d+ WMF, EMF or TIFF picture/)
    expect(warning.suggestion).toContain('GladOffice app')
  })
})
