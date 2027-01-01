// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { findBrowser } from '../src/formats/diagrams'
import { renderCommand } from '../src/commands/render'
import { imageBlocks } from '../src/mcp/run'
import { INLINE_BYTES, INLINE_LONG_SIDE } from '../src/formats/png'
import { deckAs, run, tempDir, writeMinimalPdf } from './helpers'

describe('gladoffice render', () => {
  it('rasterizes a PDF directly, one PNG per page, 1-based names and --page', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'))
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--scale', '2', '--json'])
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j.detail.via).toBe('pdfium')
    expect(j.detail.files).toEqual([
      { page: 1, path: join(shots, 'report-01.png'), width: 1224, height: 1584 },
    ])
    expect(Array.from(readFileSync(j.detail.files[0].path).slice(0, 4))).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ])

    const one = await run(['render', pdf, '--out', shots, '--page', '1', '--json'])
    expect(one.code).toBe(0)
    expect(one.json().detail.files).toHaveLength(1)
    const beyond = await run(['render', pdf, '--out', shots, '--page', '2', '--json'])
    expect(beyond.code).toBe(1)
    expect(beyond.json().message).toContain('--page out of range (1-1)')
    const zero = await run(['render', pdf, '--out', shots, '--page', '0', '--json'])
    expect(zero.code).toBe(1)
    expect(zero.json().message).toContain('1 or more')
  })

  it("render page follows the format's read tool: 0-based for a .glad or .pptx, 1-based for a PDF", async () => {
    const dir = tempDir()
    const glad = join(dir, 'one.glad')
    const made = await run(['design', 'create', '--blank', '400x300', '--out', glad, '--json'])
    expect(made.code, made.stdout).toBe(0)
    // one page: index 0, as design_read numbers it
    const beyond = await run(['render', glad, '--out', join(dir, 's'), '--page', '1', '--json'])
    expect(beyond.code).toBe(1)
    expect(beyond.json().message).toContain('--page 1 is out of range')
    expect(beyond.json().suggestion).toContain('0 to 0')
    if (findBrowser()) {
      const first = await run(['render', glad, '--out', join(dir, 's'), '--page', '0', '--json'])
      expect(first.code, first.stdout).toBe(0)
      expect(first.json().detail.files).toMatchObject([{ page: 0 }])
    }
    expect(renderCommand.options?.find((o) => o.name === 'page')?.description).toMatch(
      /0-based.*\.pptx.*1-based.*PDF/,
    )
  })

  it('render adds rulers to the PNGs on request', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'))
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--rulers', '--ruler-grid', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { files, rulers } = r.json().detail
    expect(rulers).toMatchObject({ unit: 'pt', grid: true })
    // the page (612×792 pt at 1 px a point) plus the bands
    expect(files[0]).toMatchObject({ width: 612 + rulers.left, height: 792 + rulers.top })
    const plain = await run(['render', pdf, '--out', join(dir, 'plain'), '--json'])
    expect(plain.json().detail.rulers).toBeUndefined()
    expect(plain.json().detail.files[0]).toMatchObject({ width: 612, height: 792 })
  })

  it('builds a contact sheet of every page', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'deck.pdf'), ['one', 'two'])
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--grid', '--json'])
    expect(r.code).toBe(0)
    const grid = r.json().detail.grid
    expect(grid.path).toBe(join(shots, 'deck-grid.png'))
    expect(grid.tiles).toHaveLength(2)
    expect(r.json().summary).toContain('a contact sheet')
  })

  it.skipIf(process.platform === 'win32').each([
    ['page', [], 'report-01.png'],
    ['ruled page', ['--rulers', '--ruler-grid'], 'report-01.png'],
    ['grid', ['--grid'], 'report-grid.png'],
  ] as const)(
    'render refuses a %s symlink outside the allowed roots without changing its target',
    async (_kind, flags, name) => {
      const root = tempDir()
      const outside = join(tempDir(), 'sentinel.txt')
      writeFileSync(outside, 'keep me')
      const pdf = writeMinimalPdf(join(root, 'report.pdf'))
      const shots = join(root, 'shots')
      mkdirSync(shots)
      symlinkSync(outside, join(shots, name))
      const r = await run(['render', pdf, '--out', shots, ...flags, '--json'], {
        env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root },
      })
      expect(r.code, r.stdout + r.stderr).not.toBe(0)
      expect(r.json()).toMatchObject({
        message: expect.stringContaining('outside GLADOFFICE_ALLOWED_ROOTS'),
        code: 'outside_allowed_roots',
        suggestion: 'use a path under one of detail.allowed_roots',
      })
      expect(readFileSync(outside, 'utf8')).toBe('keep me')
    },
  )

  it('answers unsupported for a format it does not draw with what it renders, and needs --out', async () => {
    const dir = tempDir()
    const odt = join(dir, 'notes.odt')
    writeFileSync(odt, 'x')
    const r = await run(['render', odt, '--out', join(dir, 'shots'), '--json'])
    expect(r.code).toBe(1)
    expect(r.json().code).toBe('unsupported')
    expect(r.json().message).toContain(
      'render takes a PDF, a Word or Excel file (.docx, .xlsx), a PowerPoint deck (.pptx, .pptm, .ppsx, .potx) or a GladOffice design (.glad)',
    )
    expect(r.json().detail.supported).toEqual([
      'pdf',
      'docx',
      'xlsx',
      'pptx',
      'pptm',
      'ppsx',
      'potx',
      'glad',
    ])
    expect(r.json().suggestion).toContain('export the document to PDF')
    const noOut = await run(['render', writeMinimalPdf(join(dir, 'a.pdf')), '--json'])
    expect(noOut.code).toBe(1)
    expect(noOut.json().message).toContain('--out')
  })

  it('the --scale help gives the page size a 16:9 deck renders at (the Slides import, 1920 px)', () => {
    const scale = renderCommand.options!.find((o) => o.name === 'scale')!.description
    expect(scale).toContain('1920 px for a 16:9 .pptx slide')
    expect(scale).not.toContain('1280')
  })

  it('render draws a .pptm, .ppsx and .potx deck as the Slides editor opens it', async () => {
    const dir = tempDir()
    for (const ext of ['pptm', 'ppsx', 'potx'] as const) {
      const deck = deckAs(ext, dir)
      const r = await run(['render', deck, '--out', join(dir, ext), '--page', '1', '--json'])
      if (!findBrowser()) {
        // the deck path, which needs a browser, not the refusal of a format render does not take
        expect(r.json().error).toBe('unsupported')
        expect(r.json().message).toMatch(/Chrome, Chromium or Edge/)
        continue
      }
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.via).toBe('browser')
      expect(r.json().detail.files).toEqual([
        expect.objectContaining({ page: 1, width: 1920, height: 1080 }),
      ])
    }
  })

  it('render draws a deck and a design with the editor renderer in a local browser', async () => {
    const dir = tempDir()
    const deck = join(dir, 'deck.pptx')
    copyFileSync(
      join(__dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
      deck,
    )
    const glad = join(dir, 'poster.glad')
    const design = await run([
      'design',
      'create',
      '--template',
      'poster-sauerteig-48-stunden-tl026',
      '--out',
      glad,
      '--json',
    ])
    expect(design.code, design.stdout).toBe(0)
    if (!findBrowser()) {
      const r = await run(['render', deck, '--out', join(dir, 'shots'), '--json'])
      expect(r.code).toBe(1)
      expect(r.json().code).toBe('unsupported')
      expect(r.json().message).toMatch(/Chrome, Chromium or Edge/)
      return
    }
    const r = await run(['render', deck, '--out', join(dir, 'shots'), '--rulers', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { files, via, rulers, formats } = r.json().detail
    expect(via).toBe('browser')
    expect(formats).toEqual(['pdf', 'docx', 'xlsx', 'glad', 'pptx', 'pptm', 'ppsx', 'potx'])
    expect(rulers).toMatchObject({ unit: 'px' })
    expect(files.length).toBeGreaterThan(1)
    // a 16:9 slide (1920 px wide in this deck) plus the ruler bands, with ink on it
    expect(files[0]).toMatchObject({
      page: 0,
      width: 1920 + rulers.left,
      height: 1080 + rulers.top,
    })
    const png = PNG.sync.read(readFileSync(files[0].path))
    const colours = new Set<number>()
    for (let i = 0; i < png.data.length; i += 4 * 97) colours.add(png.data.readUInt32BE(i))
    expect(colours.size).toBeGreaterThan(3)
    const one = await run(['render', glad, '--out', join(dir, 'design'), '--page', '0', '--json'])
    expect(one.code, one.stdout).toBe(0)
    expect(one.json().detail.files).toHaveLength(1)
    const beyond = await run([
      'render',
      glad,
      '--out',
      join(dir, 'design'),
      '--page',
      '9',
      '--json',
    ])
    expect(beyond.code).toBe(1)
    expect(beyond.json().message).toContain('out of range')
  })

  it.skipIf(!findBrowser())(
    'render draws GladOffice fonts from their files and warns of a family the machine lacks',
    async () => {
      const dir = tempDir()
      /** A 1200×200 design with one line of black text in `family`; its rendered ink width. */
      const draw = async (name: string, family: string) => {
        const glad = join(dir, `${name}.glad`)
        const made = await run(['design', 'create', '--blank', '1200x200', '--out', glad, '--json'])
        expect(made.code, made.stdout).toBe(0)
        const ops = join(dir, `${name}.json`)
        writeFileSync(
          ops,
          JSON.stringify([
            {
              op: 'addElement',
              page: 0,
              element: {
                type: 'text',
                id: 't',
                x: 0,
                y: 0,
                width: 1200,
                height: 200,
                text: 'HELLO WIDE WORLD',
                fontFamily: family,
                fontSize: 100,
                color: '#000000',
              },
            },
          ]),
        )
        const applied = await run(['design', 'apply', glad, '--ops', ops, '--json'])
        expect(applied.code, applied.stdout).toBe(0)
        const r = await run(['render', glad, '--out', join(dir, name), '--json'])
        expect(r.code, r.stdout).toBe(0)
        const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
        let right = 0
        for (let y = 0; y < png.height; y++)
          for (let x = 0; x < png.width; x++)
            if (png.data[(y * png.width + x) * 4]! < 128) right = Math.max(right, x)
        return { result: r.json(), right }
      }
      const anton = await draw('anton', 'Anton')
      expect(anton.result.detail.fonts).toMatchObject({ gladoffice: ['Anton'], missing: [] })
      expect(anton.result.warnings ?? []).not.toContainEqual(
        expect.objectContaining({ code: 'font_missing' }),
      )
      const missing = await draw('missing', 'Nosuch Display Xyz')
      expect(missing.result.detail.fonts.missing).toEqual([
        { family: 'Nosuch Display Xyz', fallback: 'sans-serif' },
      ])
      const warning = missing.result.warnings.find((w: any) => w.code === 'font_missing')
      expect(warning.message).toContain('Nosuch Display Xyz')
      expect(warning.message).toContain('sans-serif')
      // Anton is condensed: drawn in its own face it is much narrower than the fallback
      expect(anton.right).toBeLessThan(missing.right * 0.85)
      // an Office family the machine lacks is drawn in its metric-compatible face, as in the app
      const calibri = await draw('calibri', 'Calibri')
      const { fonts } = calibri.result.detail
      if (!fonts.machine.includes('Calibri'))
        expect(fonts.missing).toEqual([{ family: 'Calibri', fallback: 'Carlito' }])
      expect(calibri.right).toBeLessThan(missing.right * 0.95)
    },
  )

  it.skipIf(!findBrowser())('render draws a metafile picture of a deck', async () => {
    const dir = tempDir()
    const zip = unzipSync(new Uint8Array(readFileSync(deckAs('pptx', dir))))
    zip['ppt/media/wrench.emf'] = new Uint8Array(
      readFileSync(join(__dirname, '../../docx-engine/tests/fixtures/wrench.emf')),
    )
    const edit = (part: string, change: (xml: string) => string) => {
      zip[part] = strToU8(change(strFromU8(zip[part]!)))
    }
    edit('[Content_Types].xml', (xml) =>
      xml.replace('<Default ', '<Default Extension="emf" ContentType="image/x-emf"/><Default '),
    )
    edit('ppt/slides/_rels/slide1.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/wrench.emf"/></Relationships>',
      ),
    )
    // the picture alone on a white slide
    edit('ppt/slides/slide1.xml', (xml) =>
      xml
        .replace(
          '<p:cSld>',
          '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
        )
        .replace(
          /<p:sp>.*<\/p:sp>/s,
          '<p:pic><p:nvPicPr><p:cNvPr id="99" name="Wrench"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="3000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
        ),
    )
    const deck = join(dir, 'wrench.pptx')
    writeFileSync(deck, zipSync(zip))
    const r = await run(['render', deck, '--out', join(dir, 'shots'), '--page', '0', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
    let dark = 0
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) if (png.data[(y * png.width + x) * 4]! < 100) dark++
    expect(dark).toBeGreaterThan(500)
  })

  it.skipIf(!findBrowser())(
    'render draws an animated SVG picture as its still drawing, as every web export',
    async () => {
      const dir = tempDir()
      const glad = join(dir, 'still.glad')
      const made = await run(['design', 'create', '--blank', '200x200', '--out', glad, '--json'])
      expect(made.code, made.stdout).toBe(0)
      // red at rest; its animation turns it blue at once and keeps it blue
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
        '<rect width="200" height="200" fill="#ff0000">' +
        '<animate attributeName="fill" to="#0000ff" dur="0.01s" fill="freeze"/></rect></svg>'
      const ops = join(dir, 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([
          {
            op: 'addElement',
            page: 0,
            element: {
              type: 'image',
              id: 'art',
              x: 0,
              y: 0,
              width: 200,
              height: 200,
              src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
            },
          },
        ]),
      )
      const applied = await run(['design', 'apply', glad, '--ops', ops, '--json'])
      expect(applied.code, applied.stdout).toBe(0)
      const r = await run(['render', glad, '--out', join(dir, 'shots'), '--json'])
      expect(r.code, r.stdout).toBe(0)
      const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
      const at = ((png.height >> 1) * png.width + (png.width >> 1)) * 4
      // the still drawing: red, never the animation's blue
      expect([png.data[at], png.data[at + 1], png.data[at + 2]]).toEqual([255, 0, 0])
    },
  )

  it('mcp render attaches only the contact sheet when there is one', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'deck.pdf'), ['one', 'two'])
    const r = await run(['render', pdf, '--out', join(dir, 'shots'), '--grid', '--json'])
    const ok = r.json()
    expect(await imageBlocks(ok)).toMatchObject({ images: [{ type: 'image' }], omitted: 0 })
    expect((await imageBlocks(ok)).images[0]!.data).toBe(
      readFileSync(ok.detail.grid.path).toString('base64'),
    )
    delete ok.detail.grid
    expect((await imageBlocks(ok)).images).toHaveLength(2)
  })

  it('attaches a large picture smaller than the PNG on disk', async () => {
    const dir = tempDir()
    // a noisy 1300 x 1800 poster: well over a megabyte as PNG
    const big = new PNG({ width: 1300, height: 1800 })
    for (let i = 0; i < big.data.length; i++) big.data[i] = (i * 2654435761) >>> 24
    const path = join(dir, 'poster.png')
    writeFileSync(path, PNG.sync.write(big))
    const { images, scaled } = await imageBlocks({
      status: 'ok',
      tool: 'render',
      summary: '',
      detail: { files: [{ path }] },
    })
    expect(scaled).toBe(1)
    const inline = Buffer.from(images[0]!.data, 'base64')
    expect(inline.byteLength).toBeLessThanOrEqual(INLINE_BYTES)
    const decoded = PNG.sync.read(inline)
    expect(Math.max(decoded.width, decoded.height)).toBeLessThanOrEqual(INLINE_LONG_SIDE)
    expect(decoded.width / decoded.height).toBeCloseTo(1300 / 1800, 1)
    expect(PNG.sync.read(readFileSync(path)).width).toBe(1300)
  })
})
