// SPDX-License-Identifier: Apache-2.0
// The .glad package from the CLI (docs/spec/editors/design.md, The .glad file;
// docs/spec/agent-editors.md, Designs): what the design commands read and write, and a deck as
// Slides' Project file in Node (docs/spec/conversions.md, Headless exports, Designs and decks).
import {
  chmodSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { GLAD_MIMETYPE, gladPackageKind, isGladPackage } from '@gladoffice/platform/zip-head'
import { serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import { fillDeco } from '@gladoffice/artboard/utils/deco'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/types'
import { importPptx } from '@gladoffice/pptx-artboard/import'
import { BUSINESS_DECK, deckAs, readGladFile, run, tempDir } from './helpers'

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
    const written = await readGladFile(out)
    // the app's Project file: importPptx named after the file, then fillDeco (artboard island)
    const { doc } = await importPptx(new Uint8Array(readFileSync(BUSINESS_DECK)), {
      name: '01_standard_business',
    })
    fillDeco(doc)
    expect(shape(written)).toEqual(shape(doc))
    const bytes = new Uint8Array(readFileSync(out))
    expect([isGladPackage(bytes), gladPackageKind(bytes)]).toEqual([true, 'deck'])
  })

  it('convert pptm, ppsx and potx→glad open as a pptx', async () => {
    const dir = tempDir()
    for (const ext of ['pptm', 'ppsx', 'potx'] as const) {
      const { r, out } = await toGlad(deckAs(ext, dir), dir)
      expect(r.code, `${ext}: ${r.stdout}`).toBe(0)
      const doc = await readGladFile(out)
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
    const warning = r
      .json()
      .warnings.find((w: { code: string }) => w.code === 'pictures_not_converted')
    expect(warning.message).toMatch(/^\d+ WMF, EMF or TIFF picture/)
    expect(warning.suggestion).toContain('GladOffice app')
  })
})

describe('the design commands read and write the .glad package', () => {
  const blank = async (dir: string, kind = 'deck') => {
    const out = join(dir, 'made.glad')
    const r = await run(['design', 'create', '--blank', '1920x1080', '--kind', kind, '--out', out])
    expect(r.code, r.stdout).toBe(0)
    return out
  }

  it('design create writes a package whose first entry is the stored mimetype', async () => {
    const out = await blank(tempDir())
    const bytes = new Uint8Array(readFileSync(out))
    expect(isGladPackage(bytes)).toBe(true)
    expect(gladPackageKind(bytes)).toBe('deck')
    expect(Object.keys(unzipSync(bytes))).toEqual([
      'mimetype',
      'kind',
      'document.json',
      expect.stringMatching(/^pages\/[A-Za-z0-9_-]+\.json$/),
    ])
    expect(strFromU8(unzipSync(bytes).mimetype!)).toBe(GLAD_MIMETYPE)
    expect((await readGladFile(out)).width).toBe(1920)
  })

  it('design apply saves pictures under media and reads them back as data URLs', async () => {
    const dir = tempDir()
    const out = await blank(dir, 'design')
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addElement', page: 0, element: { type: 'image', id: 'a', src: png } },
        { op: 'addElement', page: 0, element: { type: 'image', id: 'b', src: png } },
      ]),
    )
    const r = await run(['design', 'apply', out, '--ops', ops, '--json'])
    expect(r.code, r.stdout).toBe(0)
    const files = unzipSync(new Uint8Array(readFileSync(out)))
    expect(Object.keys(files).filter((name) => name.startsWith('media/'))).toHaveLength(1)
    for (const [name, data] of Object.entries(files))
      if (name.endsWith('.json')) expect(strFromU8(data), name).not.toContain('data:image/png')
    const doc = await readGladFile(out)
    expect(doc.pages[0].elements.map((el: { src: string }) => el.src)).toEqual([png, png])
  })

  it('design read, info and render refuse a plain JSON .glad as not a valid design', async () => {
    const dir = tempDir()
    const file = join(dir, 'old.glad')
    writeFileSync(file, serializeDoc(createDocument({ name: 'Old', width: 100, height: 100 })))
    for (const argv of [
      ['design', 'read', file, '--json'],
      ['info', file, '--json'],
    ]) {
      const r = await run(argv)
      expect(r.code, argv.join(' ')).not.toBe(0)
      expect(r.json()).toMatchObject({ code: 'invalid_file' })
      expect(r.json().message).toContain(
        'old.glad is not a valid .glad design: not a GladOffice package',
      )
    }
    const check = await run(['design', 'check', file, '--json'])
    expect(check.json().detail.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
  })

  it('a design from a newer GladOffice is refused with its sentence and never rewritten', async () => {
    const dir = tempDir()
    const file = join(dir, 'newer.glad')
    const newer = { ...createDocument({ name: 'Newer', width: 100, height: 100 }), schema: 7 }
    writeFileSync(
      file,
      zipSync({
        mimetype: [strToU8(GLAD_MIMETYPE), { level: 0 }],
        'document.json': strToU8(JSON.stringify(newer)),
      }),
    )
    const before = readFileSync(file)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
    const sentence =
      'This design was made with a newer GladOffice (file schema 7; this version reads 6). Update GladOffice to open it.'
    for (const argv of [
      ['design', 'read', file, '--json'],
      ['design', 'apply', file, '--ops', ops, '--json'],
    ]) {
      const r = await run(argv)
      expect(r.json()).toMatchObject({
        code: 'newer_format',
        message: sentence,
        detail: { format: 'glad', file_schema: 7, app_schema: 6 },
      })
    }
    expect(readFileSync(file)).toEqual(before)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'an unreadable or oversized file beside a .glad folder never fails its check, read or pack',
    async () => {
      const dir = tempDir()
      const folder = join(dir, 'kept.glad')
      expect((await run(['design', 'unpack', await blank(dir), folder])).code).toBe(0)
      writeFileSync(join(folder, 'notes.bin'), 'mine')
      chmodSync(join(folder, 'notes.bin'), 0)
      // over the 1 GiB a file of a .glad, by its size on disk (sparse: nothing is written)
      writeFileSync(join(folder, 'backup.bin'), '')
      truncateSync(join(folder, 'backup.bin'), 1025 * 1024 * 1024)
      try {
        for (const args of [
          ['design', 'check', folder, '--json'],
          ['design', 'read', folder, '--json'],
          ['design', 'pack', folder, join(dir, 'packed.glad'), '--json'],
        ]) {
          const r = await run(args)
          expect(r.code, `${args.join(' ')}: ${r.stderr || r.stdout}`).toBe(0)
        }
      } finally {
        chmodSync(join(folder, 'notes.bin'), 0o644)
      }
      expect(Object.keys(unzipSync(readFileSync(join(dir, 'packed.glad'))))).not.toContain(
        'notes.bin',
      )
    },
  )

  it('design check warns about a key inside a field and a file the package does not hold', async () => {
    const dir = tempDir()
    const folder = join(dir, 'odd-src.glad')
    const made = await run(['design', 'unpack', await blank(dir), folder])
    expect(made.code, made.stderr).toBe(0)
    const pageFile = join(folder, 'pages', readdirSync(join(folder, 'pages'))[0]!)
    const page = JSON.parse(readFileSync(pageFile, 'utf-8'))
    page.transition = { effect: 'fade', duration: 400, wobble: true }
    writeFileSync(pageFile, JSON.stringify(page))
    writeFileSync(join(folder, 'notes.txt'), 'to do')
    const r = await run(['design', 'check', folder, '--json'])
    expect(r.code, r.stderr).toBe(0)
    const issues = r.json().detail.issues as { code: string; level: string; message: string }[]
    expect(issues.filter((i) => i.code === 'unknown_field')).toEqual([
      expect.objectContaining({
        level: 'warning',
        message: expect.stringMatching(/^pages\/.+\.json: transition\.wobble: /),
      }),
    ])
    expect(issues.filter((i) => i.code === 'unknown_entry')).toEqual([
      expect.objectContaining({
        level: 'warning',
        message: expect.stringMatching(/^notes\.txt: /),
      }),
    ])
  })

  it('info names a .glad saved under an Office name as the design it is', async () => {
    const dir = tempDir()
    const out = await blank(dir)
    const misnamed = join(dir, 'deck.pptx')
    copyFileSync(out, misnamed)
    const r = await run(['slides', 'read', misnamed, '--json'])
    expect(r.json().message).toContain('is a GladOffice design (.glad)')
    const info = await run(['info', join(dir, 'made.glad'), '--json'])
    expect(info.json().detail).toMatchObject({ format: 'glad', kind: 'deck', pages: 1 })
    const renamed = join(dir, 'made.zip')
    copyFileSync(out, renamed)
    expect((await run(['info', renamed, '--json'])).json().detail).toMatchObject({
      format: 'glad',
      extension: 'zip',
    })
  })
})
