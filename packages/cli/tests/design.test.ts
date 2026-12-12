// SPDX-License-Identifier: Apache-2.0
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOOLS } from '../src/mcp/tools'
import { loadTypedSchemas } from '../src/mcp/op-schemas'
import { createShape, createText } from '@gladoffice/artboard/utils/factory'
import { createMedia } from '@gladoffice/artboard/media/media'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'
import { findBrowser } from '../src/formats/diagrams'

async function blank(dir: string, size = '1080x1080'): Promise<string> {
  const file = join(dir, 'poster.glad')
  const r = await run([
    'design',
    'create',
    '--blank',
    size,
    '--name',
    'Poster',
    '--out',
    file,
    '--json',
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

async function apply(file: string, ops: unknown[], extra: string[] = []) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, ...extra, '--json'])
}

async function read(file: string) {
  const r = await run(['design', 'read', file, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail
}

async function styledDesign() {
  const file = await blank(tempDir())
  const paragraphs = [
    {
      runs: [
        { text: 'Hello ' },
        { text: '{{Name}}', fontWeight: 700, color: '#cc0000' },
        { text: '!', italic: true },
      ],
    },
  ]
  const result = await apply(file, [
    {
      op: 'addElement',
      page: 0,
      element: { type: 'text', id: 'title', text: 'Hello {{Name}}!', paragraphs },
    },
  ])
  expect(result.code, result.stdout).toBe(0)
  return { file, paragraphs }
}

describe('design rich text', () => {
  it.skipIf(!findBrowser())(
    'design check reports export font availability for default text',
    async () => {
      const { file } = await styledDesign()
      const fonts = tempDir()
      writeFileSync(join(fonts, 'manifest.json'), '{"families":{}}')
      const check = await run(['design', 'check', file, '--json'], {
        env: { ...process.env, GLADOFFICE_FONTS_DIR: fonts },
      })
      expect(check.code, check.stdout).toBe(0)
      const { summary, detail } = check.json()
      expect(summary).toContain('Font names were checked against the design catalogue.')
      expect([
        ...detail.fonts.machine,
        ...detail.fonts.missing.map((entry: { family: string }) => entry.family),
      ]).toContain('Inter')
    },
  )

  it('the font guide lists a hosted family only when a referenced file exists', async () => {
    const fonts = tempDir()
    writeFileSync(
      join(fonts, 'manifest.json'),
      JSON.stringify({ families: { 'Local Sans': { slug: 'inter' } } }),
    )
    mkdirSync(join(fonts, 'inter'))
    writeFileSync(
      join(fonts, 'inter', 'faces.json'),
      JSON.stringify({ ranges: [], faces: [{ file: 'latin.woff2', weight: [400, 400] }] }),
    )
    const guide = async () =>
      (
        await run(['guide', 'design', 'fonts', '--json'], {
          env: { ...process.env, GLADOFFICE_FONTS_DIR: fonts },
        })
      ).json().detail.fonts.gladoffice
    expect(await guide()).toEqual([])
    copyFileSync(
      join(
        __dirname,
        '../../../apps/docs/src/renderer/fonts/GladOfficePoppins-Regular-subset.woff2',
      ),
      join(fonts, 'inter', 'latin.woff2'),
    )
    expect(await guide()).toEqual(['Local Sans'])
  })

  it('creates a website using the website alias and routes HTML edits to text tools', async () => {
    const dir = tempDir()
    const site = join(dir, 'site.glad')
    const made = await run([
      'design',
      'create',
      '--kind',
      'website',
      '--blank',
      '960x640',
      '--out',
      site,
    ])
    expect(made.code, made.stderr).toBe(0)
    expect((await readGladFile(site)).kind).toBe('site')
    const html = join(dir, 'site.html')
    const folder = join(dir, 'unpacked.html')
    const unpacked = await run(['design', 'unpack', site, folder])
    expect(unpacked.code, unpacked.stderr).toBe(0)
    expect((await read(folder)).pages).toEqual((await read(site)).pages)
    writeFileSync(html, '<h1>Repair Café</h1>')
    const rejected = await run(['design', 'read', html, '--json'])
    expect(rejected.json()).toMatchObject({
      code: 'invalid_file',
      suggestion:
        'For an exact edit to a plain HTML file, use `text_read` and `text_apply`. Design tools open `.glad` projects.',
    })
  })

  it('design read exposes canonical styled paragraphs', async () => {
    const { file, paragraphs } = await styledDesign()
    expect((await read(file)).pages[0].elements[0]).toMatchObject({
      text: 'Hello {{Name}}!',
      paragraphs,
    })
  })

  it('design setText removes stale runs from the saved file', async () => {
    const { file } = await styledDesign()
    const result = await apply(file, [{ op: 'setText', id: 'title', text: 'Plain replacement' }])
    expect(result.code, result.stdout).toBe(0)
    const element = (await readGladFile(file)).pages[0].elements[0]
    expect(element.text).toBe('Plain replacement')
    expect(element.paragraphs).toBeUndefined()
    expect(result.json().detail.check.errors).toBe(0)
  })

  it('bulkCreate saves one filled page per row in the .glad file', async () => {
    const { file } = await styledDesign()
    const result = await apply(file, [
      { op: 'bulkCreate', page: 0, rows: [{ Name: 'Ada', src: 'literal.txt' }, { Name: 'Lin' }] },
    ])
    expect(result.code, result.stdout).toBe(0)
    const { pages } = await readGladFile(file)
    expect(result.json().detail.records[0].ids).toEqual(
      pages.map((page: { id: string }) => page.id),
    )
    expect(pages.map((page: { elements: { text: string }[] }) => page.elements[0]!.text)).toEqual([
      'Hello Ada!',
      'Hello Lin!',
    ])
  })

  it('design fillFields preserves run styles through save and reload', async () => {
    const { file } = await styledDesign()
    const result = await apply(file, [{ op: 'fillFields', values: { name: 'Ada' } }])
    expect(result.code, result.stdout).toBe(0)
    expect(result.json().detail.records[0].changed).toBe(1)
    const element = (await read(file)).pages[0].elements[0]
    expect(element).toMatchObject({
      text: 'Hello Ada!',
      paragraphs: [
        {
          runs: [
            { text: 'Hello ' },
            { text: 'Ada', fontWeight: 700, color: '#cc0000' },
            { text: '!', italic: true },
          ],
        },
      ],
    })
    expect(result.json().detail.check.errors).toBe(0)
  })

  it('design fillFields uses the plain-text fallback for placeholders spanning runs', async () => {
    const { file } = await styledDesign()
    const doc = await readGladFile(file)
    doc.pages[0].elements[0].paragraphs = [
      { runs: [{ text: 'Hello {{Na' }, { text: 'me}}!', italic: true }] },
    ]
    await writeGladFile(file, doc)
    const result = await apply(file, [{ op: 'fillFields', values: { NAME: 'Ada' } }])
    expect(result.code, result.stdout).toBe(0)
    const saved = (await readGladFile(file)).pages[0].elements[0]
    expect(saved.text).toBe('Hello Ada!')
    expect(saved.paragraphs).toBeUndefined()
  })

  it('design setRichText saves canonical paragraphs and their plain-text mirror', async () => {
    const { file } = await styledDesign()
    const result = await apply(file, [
      {
        op: 'setRichText',
        id: 'title',
        paragraphs: [
          {
            runs: [
              { text: 'Red', color: '#cc0000' },
              { text: ' text', color: '#cc0000' },
              { text: '' },
            ],
          },
          { runs: [{ text: 'Next', fontSize: 32, underline: true }] },
        ],
      },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect((await read(file)).pages[0].elements[0]).toMatchObject({
      text: 'Red text\nNext',
      paragraphs: [
        { runs: [{ text: 'Red text', color: '#cc0000' }] },
        { runs: [{ text: 'Next', fontSize: 32, underline: true }] },
      ],
    })
    expect(result.json().detail.check.errors).toBe(0)
  })

  it('design setRichText rejects malformed runs atomically', async () => {
    const { file } = await styledDesign()
    const before = readFileSync(file, 'utf8')
    for (const paragraphs of [
      [],
      [{ runs: [{ text: 1 }] }],
      [{ runs: [{ text: 'x', fontSize: -1 }] }],
      [{ runs: [{ text: 'x', italic: 'yes' }] }],
    ]) {
      const result = await apply(file, [
        { op: 'setText', id: 'title', text: 'Must roll back' },
        { op: 'setRichText', id: 'title', paragraphs },
      ])
      expect(result.code).toBe(1)
      expect(result.json().detail.failures[0]).toMatchObject({
        index: 1,
        op: 'setRichText',
        code: 'op_rejected',
      })
      expect(readFileSync(file, 'utf8')).toBe(before)
    }
  })
})

describe('gladoffice design', () => {
  it('design apply saves website semantics in a .glad file', async () => {
    const file = join(tempDir(), 'coast.glad')
    const made = await run([
      'design',
      'create',
      '--blank',
      '1440x900',
      '--kind',
      'site',
      '--out',
      file,
      '--json',
    ])
    expect(made.code, made.stdout).toBe(0)
    const result = await apply(file, [
      { op: 'addPage', name: 'Home', role: 'home' },
      { op: 'removePage', page: 0 },
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'group',
          id: 'hero',
          role: 'section',
          section: 'hero',
          width: 1440,
          height: 720,
          x: 0,
          y: 0,
          children: [
            { type: 'text', id: 'title', role: 'title', text: 'Visit the coast' },
            { type: 'image', id: 'photo', role: 'picture', alt: 'A boat in the harbour', y: 200 },
          ],
        },
      },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect((await readGladFile(file)).pages[0]).toMatchObject({
      name: 'Home',
      role: 'home',
      elements: [
        {
          id: 'hero',
          role: 'section',
          section: 'hero',
          children: [
            { id: 'title', role: 'title' },
            { id: 'photo', role: 'picture', alt: 'A boat in the harbour' },
          ],
        },
      ],
    })
  })

  it('the CLI applies design ops and re-reads the result', async () => {
    const file = await blank(tempDir())
    expect(await read(file)).toMatchObject({
      name: 'Poster',
      kind: 'design',
      width: 1080,
      height: 1080,
      pageCount: 1,
      elementCount: 0,
    })

    const r = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'title',
          text: 'Hello {{Name}}',
          x: 80,
          y: 80,
          width: 900,
          fontSize: 64,
        },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'box', fill: '#ff0000' },
        index: 0,
      },
      { op: 'setFill', id: 'box', fill: '#00aa88' },
      { op: 'setFill', page: 0, fill: '#101820' },
      { op: 'move', id: 'box', dx: 10, y: 500 },
      { op: 'resize', id: 'box', width: 300 },
      { op: 'setFill', id: 'title', fill: '#ffffff' },
      { op: 'fillFields', values: { name: 'Ada' } },
      { op: 'addPage', duplicate: 0, name: 'Copy' },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.records[0]).toMatchObject({ op: 'addElement', created: 'title' })
    expect(r.json().detail.check).toMatchObject({ errors: 0 })

    const after = await read(file)
    expect(after.pageCount).toBe(2)
    const [page] = after.pages
    expect(page.background).toBe('#101820')
    expect(page.elements.map((e: { id: string }) => e.id)).toEqual(['box', 'title'])
    expect(page.elements[0]).toMatchObject({
      type: 'shape',
      fill: '#00aa88',
      x: 110,
      y: 500,
      width: 300,
    })
    expect(page.elements[1]).toMatchObject({ type: 'text', text: 'Hello Ada', color: '#ffffff' })
    expect(after.pages[1].name).toBe('Copy')
    expect(after.pages[1].elements[1].id).not.toBe('title')

    const removed = await apply(file, [
      { op: 'removePage', page: 1 },
      { op: 'removeElement', id: 'box' },
      { op: 'setText', id: 'title', text: 'Bye' },
      { op: 'updateElement', id: 'title', set: { fontSize: 48, align: 'center' } },
    ])
    expect(removed.code, removed.stdout).toBe(0)
    const last = await read(file)
    expect(last.pageCount).toBe(1)
    expect(last.pages[0].elements).toHaveLength(1)
    expect(last.pages[0].elements[0]).toMatchObject({ text: 'Bye', font: 'Inter 48px 400' })

    const human = await run(['design', 'read', file])
    expect(human.stdout).toContain('title text')
    expect(human.stdout).toContain('"Bye"')
  })

  it('design create refuses an existing file without --force, with exit 2 and output_exists', async () => {
    const out = join(tempDir(), 'made.glad')
    expect((await run(['design', 'create', '--blank', '800x600', '--out', out])).code).toBe(0)
    const again = await run(['design', 'create', '--blank', '640x480', '--out', out, '--json'])
    expect(again.code).toBe(2)
    expect(again.json()).toMatchObject({ code: 'output_exists' })
    expect(again.json().message).toContain('--force')
    // the file is untouched; --force writes the new one
    expect((await readGladFile(out)).width).toBe(800)
    const forced = await run(['design', 'create', '--blank', '640x480', '--out', out, '--force'])
    expect(forced.code).toBe(0)
    expect((await readGladFile(out)).width).toBe(640)
  })

  it("design apply grows a website's page to hold what it places below its end", async () => {
    const file = join(tempDir(), 'site.glad')
    const made = await run([
      'design',
      'create',
      '--blank',
      '1440x900',
      '--kind',
      'site',
      '--out',
      file,
    ])
    expect(made.code, made.stdout).toBe(0)
    // 25 sections of 360 px, down to 9,000 px: a site built element by element
    const ops = Array.from({ length: 25 }, (_, i) => ({
      op: 'addElement',
      page: 0,
      element: { type: 'shape', id: `band${i}`, x: 0, y: i * 360, width: 1440, height: 360 },
    }))
    const r = await apply(file, ops)
    expect(r.code, r.stdout).toBe(0)
    const saved = await readGladFile(file)
    expect(saved.pages[0]!.height).toBe(9000)
    const check = await run(['design', 'check', file, '--json'])
    const issues = check.json().detail.issues as { code: string }[]
    expect(issues.filter((issue) => issue.code === 'off-page')).toEqual([])
    // a design keeps its page size: only a website's fixed page grows
    const poster = await blank(tempDir())
    expect(
      (await apply(poster, [{ ...ops[24]!, element: { ...ops[24]!.element, y: 2000 } }])).code,
    ).toBe(0)
    expect((await readGladFile(poster)).pages[0]!.height).toBeUndefined()
  })

  it('rejects a batch atomically with the failing index, reason and suggestion', async () => {
    const file = await blank(tempDir())
    const before = readFileSync(file, 'utf8')
    const missing = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'text', id: 't1', text: 'x' } },
      { op: 'setText', id: 't2', text: 'y' },
    ])
    expect(missing.code).toBe(1)
    expect(missing.json()).toMatchObject({ code: 'target_not_found' })
    expect(missing.json().detail.failures[0]).toMatchObject({
      index: 1,
      op: 'setText',
      did_you_mean: 't1',
    })
    expect(readFileSync(file, 'utf8')).toBe(before)

    const unknown = await apply(file, [{ op: 'setTxt', id: 'x', text: 'y' }])
    expect(unknown.json()).toMatchObject({ code: 'unknown_op' })
    expect(unknown.json().detail.failures[0].did_you_mean).toBe('setText')

    const page = await apply(file, [{ op: 'removePage', page: 3 }])
    expect(page.json()).toMatchObject({ code: 'out_of_range' })
    const bad = await apply(file, [{ op: 'move', id: 7 }])
    expect(bad.json()).toMatchObject({ code: 'op_rejected' })
    expect(bad.json().detail.failures[0].usage).toContain('move {id')

    const dry = await apply(file, [{ op: 'addPage' }], ['--dry-run'])
    expect(dry.code).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('design apply refuses to write a design its ops leave invalid', async () => {
    const file = await blank(tempDir())
    const before = readFileSync(file, 'utf8')
    const bad = await apply(file, [{ op: 'setFill', page: 0, fill: 'reddish' }])
    expect(bad.code).toBe(1)
    expect(bad.json()).toMatchObject({ code: 'op_rejected' })
    expect(bad.json().detail.check.new.join('\n')).toContain('invalid color')
    expect(readFileSync(file, 'utf8')).toBe(before)
    // a dry run reports the same verdict and writes nothing either
    const dry = await apply(file, [{ op: 'setFill', page: 0, fill: 'reddish' }], ['--dry-run'])
    expect(dry.code).toBe(0)
    expect(dry.json().detail.check.errors).toBe(1)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('a font that cannot draw Han text names the fonts that can', async () => {
    const file = await blank(tempDir())
    const add = (fontFamily: string) => [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 't',
          text: '夜市音乐节',
          x: 80,
          y: 80,
          width: 900,
          fontSize: 64,
          fontFamily,
        },
      },
    ]
    const bad = (await apply(file, add('Bree Serif'))).json()
    expect(bad).toMatchObject({ code: 'op_rejected' })
    expect(bad.message).toContain('cannot render Han text')
    expect(bad.suggestion).toMatch(/fonts that draw it — Han: Noto Sans SC, /)
    const family = /Han: Noto Sans SC, ([^,;(]+)/.exec(bad.suggestion)![1]!.trim()
    // the families named do draw it
    expect((await apply(file, add(family))).json().status).toBe('ok')
  })

  it('design apply rejects invalid warning-like IDs and rendering styles without changing the file', async () => {
    const file = await blank(tempDir())
    const added = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'shape', id: 'off-page' } },
    ])
    expect(added.code, added.stdout).toBe(0)
    const before = readFileSync(file, 'utf8')
    for (const set of [
      { x: 'invalid' },
      { fill: 'likely overflows' },
      { fillImage: { src: 'https://outside.example/track.svg', mode: 'stretch' } },
      {
        shadow: {
          x: 0,
          y: 0,
          blur: 5,
          color: 'red;background-image:url(https://outside.example/track.svg)',
        },
      },
    ]) {
      const rejected = await apply(file, [{ op: 'updateElement', id: 'off-page', set }])
      expect(rejected.code, rejected.stdout).toBe(1)
      // the op schema refuses a bad value or field; the validator what the schema lets through
      const detail = rejected.json().detail
      expect(detail.check?.errors ?? detail.failures?.length).toBeGreaterThan(0)
      expect(readFileSync(file, 'utf8')).toBe(before)
    }
    expect((await read(file)).pages[0].elements[0].x).toBeTypeOf('number')
  })

  it('design setFill writes the requested solid fill over saved picture and pattern fills', async () => {
    const file = await blank(tempDir())
    const raw = await readGladFile(file)
    raw.pages[0].elements = [
      createShape({
        id: 'picture',
        fillImage: { src: 'data:image/png;base64,AA==', mode: 'stretch' },
      }),
      createShape({
        id: 'pattern',
        fillPattern: { preset: 'pct50', fg: '#000000', bg: '#ffffff' },
      }),
    ]
    await writeGladFile(file, raw)
    const result = await apply(
      file,
      ['picture', 'pattern'].map((id) => ({ op: 'setFill', id, fill: '#ff2222' })),
    )
    expect(result.code, result.stdout).toBe(0)
    const saved = await readGladFile(file)
    for (const shape of saved.pages[0].elements) {
      expect(shape.fill).toBe('#ff2222')
      expect(shape.fillImage).toBeUndefined()
      expect(shape.fillPattern).toBeUndefined()
    }
    expect(
      (await read(file)).pages[0].elements.map((shape: { fill: string }) => shape.fill),
    ).toEqual(['#ff2222', '#ff2222'])
  })

  it('design apply keeps background music with its edited score and trim', async () => {
    const file = await blank(tempDir())
    const raw = await readGladFile(file)
    const music = {
      piece: 'canon',
      name: 'Canon in D',
      score: `data:application/vnd.gladoffice.music+json;base64,${btoa('{"title":"edited"}')}`,
      trim: { start: 1, end: 3, fadeIn: 0.5, fadeOut: 0, length: 10 },
    }
    raw.pages[0].elements = [
      createShape({ id: 'box' }),
      {
        ...createMedia({
          kind: 'audio',
          src: 'data:audio/mpeg;base64,AQID',
          mimeType: 'audio/mpeg',
        }),
        id: 'music',
        loop: true,
        music,
      },
    ]
    await writeGladFile(file, raw)
    const result = await apply(file, [{ op: 'setFill', id: 'box', fill: '#ff2222' }])
    expect(result.code, result.stdout).toBe(0)
    const saved = await readGladFile(file)
    expect(saved.pages[0].elements[1]).toMatchObject({ id: 'music', music })
  })

  it('design check lists critic findings and writes an overlay', async () => {
    const dir = tempDir()
    const file = await blank(dir, '1920x1080')
    const added = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'a', x: 100, y: 100, width: 300, height: 100 },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'b', x: 102, y: 260, width: 300, height: 100 },
      },
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'out',
          text: 'Quarterly results',
          x: 1750,
          y: 600,
          width: 400,
          fontSize: 40,
        },
      },
    ])
    expect(added.code, added.stdout).toBe(0)
    const overlay = join(dir, 'overlay')
    const r = await run(['design', 'check', file, '--overlay', overlay, '--json'])
    const detail = r.json().detail
    const offPage = detail.issues.find((i: { code: string }) => i.code === 'off-page')
    // measured with estimates: at most a warning, marked as such
    expect(offPage).toMatchObject({ level: 'warning', path: 'page 0', ids: ['out'] })
    expect(offPage.message).toMatch(/estimated/)
    expect(offPage.box).toHaveLength(4)
    expect(offPage.fix).toBeTruthy()
    expect(detail.issues.some((i: { code: string }) => i.code === 'misaligned')).toBe(true)
    expect(detail.files).toEqual([{ page: 0, path: join(overlay, 'poster-check-p0.png') }])
    expect(Array.from(readFileSync(detail.files[0].path).slice(0, 4))).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ])
    // a page without findings has no overlay
    const one = await run(['design', 'check', file, '--page', '0', '--json'])
    expect(one.json().detail.files).toBeUndefined()
  })

  it('design check with a page keeps to that page and draws its overlay', async () => {
    const dir = tempDir()
    const file = await blank(dir, '1920x1080')
    const added = await apply(file, [
      { op: 'addPage' },
      { op: 'addElement', page: 0, element: { type: 'text', text: 'Hi', fontFamily: 'Segoe UI' } },
    ])
    expect(added.code, added.stdout).toBe(0)
    const all = (await run(['design', 'check', file, '--json'])).json().detail
    expect(all.issues.some((i: { path: string }) => i.path === 'page 0')).toBe(true)
    const overlay = join(dir, 'overlay')
    const one = (
      await run(['design', 'check', file, '--page', '1', '--overlay', overlay, '--json'])
    ).json().detail
    expect(one.issues.filter((i: { path: string }) => i.path === 'page 0')).toEqual([])
    expect(one.files).toEqual([{ page: 1, path: join(overlay, 'poster-check-p1.png') }])
  })

  it('design check never writes an overlay through a link out of the allowed roots', async () => {
    const root = tempDir()
    const outside = join(tempDir(), 'sentinel.txt')
    writeFileSync(outside, 'keep me')
    const file = await blank(root, '1920x1080')
    const added = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: {
          type: 'text',
          id: 'out',
          text: 'Quarterly results',
          x: 1750,
          y: 600,
          width: 400,
          fontSize: 40,
        },
      },
    ])
    expect(added.code, added.stdout).toBe(0)
    const overlay = join(root, 'overlay')
    mkdirSync(overlay)
    symlinkSync(outside, join(overlay, 'poster-check-p0.png'))
    const env = { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root }
    const r = await run(['design', 'check', file, '--overlay', overlay, '--json'], { env })
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toMatch(/outside GLADOFFICE_ALLOWED_ROOTS/)
    expect(readFileSync(outside, 'utf8')).toBe('keep me')
  })

  it('checks a design with the template validator', async () => {
    const dir = tempDir()
    const file = await blank(dir)
    const clean = await run(['design', 'check', file, '--json'])
    expect(clean.code).toBe(0)
    expect(clean.json().detail.counts).toEqual({ error: 0, warning: 0, info: 0 })

    const raw = await readGladFile(file)
    raw.pages[0].elements.push(
      createText({ id: 'bad', text: 'Hi', fontFamily: 'Comic Nope', color: 'reddish' }),
    )
    await writeGladFile(file, raw)
    const issues = (await run(['design', 'check', file, '--json'])).json().detail
    expect(issues.counts.error).toBe(1)
    const messages = issues.issues.map((i: { message: string }) => i.message).join('\n')
    expect(messages).toContain('invalid color "reddish"')
    // a font that is not a GladOffice font (a device font) is a warning
    expect(issues.issues).toContainEqual(
      expect.objectContaining({
        code: 'font',
        level: 'warning',
        message: expect.stringContaining('"Comic Nope" is not a GladOffice font'),
      }),
    )

    const broken = join(dir, 'broken.glad')
    writeFileSync(broken, '{"schema":2}')
    const parsed = (await run(['design', 'check', broken, '--json'])).json().detail
    expect(parsed.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
    expect((await run(['design', 'read', broken, '--json'])).json().code).toBe('invalid_file')
  })

  it('a design may use a device font with a warning; a template may not', async () => {
    const file = await blank(tempDir())
    const result = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'text', text: 'Hi', fontFamily: 'Segoe UI' } },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(result.json().detail.check).toMatchObject({ errors: 0, warnings: 1 })
    const check = (await run(['design', 'check', file, '--json'])).json()
    expect(check.detail.counts).toMatchObject({ error: 0, warning: 1 })
  })

  it('creates a design from a library template with its images inlined', async () => {
    const dir = tempDir()
    const out = join(dir, 'app.glad')
    const r = await run([
      'design',
      'create',
      '--template',
      'mobile-app-halfmile-dawn-run-summary-g2006',
      '--out',
      out,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      template: 'mobile-app-halfmile-dawn-run-summary-g2006',
      kind: 'app',
    })
    expect(r.json().detail.missingAssets).toBeUndefined()
    const text = JSON.stringify(await readGladFile(out))
    expect(text).not.toContain('"asset:')
    expect(text).toContain('data:image/')
    const check = (await run(['design', 'check', out, '--json'])).json().detail
    // the validator passes it; layout findings are the critic's
    expect(
      check.issues.filter((i: { code: string; level: string }) => i.code === 'schema'),
    ).toEqual([])

    const typo = await run([
      'design',
      'create',
      '--template',
      'mobile-app-fitnes',
      '--out',
      join(dir, 'x.glad'),
      '--json',
    ])
    expect(typo.json()).toMatchObject({ code: 'file_not_found' })
    const both = await run([
      'design',
      'create',
      '--blank',
      '100x100',
      '--template',
      'x',
      '--out',
      join(dir, 'y.glad'),
      '--json',
    ])
    expect(both.code).toBe(1)
    const size = await run([
      'design',
      'create',
      '--blank',
      '10x10',
      '--out',
      join(dir, 'z.glad'),
      '--json',
    ])
    expect(size.json().code).toBe('invalid_argument')
  })

  it('creates a design from a template whose backgrounds and fills are shipped pictures, inlined', async () => {
    // its page backgrounds and texture fills are asset: pictures (templates IMAGES.md, Embedded pictures)
    const id = 'brochure-jade-thread-rainforest-g30868'
    const source = readFileSync(
      new URL(`../../templates/templates/${id}.json`, import.meta.url),
      'utf8',
    )
    expect(source).toMatch(/"backgroundImage":\s*\{\s*"src":\s*"asset:/)
    const out = join(tempDir(), 'brochure.glad')
    const r = await run(['design', 'create', '--template', id, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.missingAssets).toBeUndefined()
    const doc = await readGladFile(out)
    expect(JSON.stringify(doc)).not.toContain('"asset:')
    expect(
      doc.pages.some((p: { backgroundImage?: { src: string } }) =>
        p.backgroundImage?.src.startsWith('data:image/webp;base64,'),
      ),
    ).toBe(true)
  })

  it('publishes the op catalog to guide and the MCP tools', async () => {
    const guide = (await run(['guide', 'design', '--json'])).json().detail
    const ops = guide.ops.map((o: { op: string }) => o.op)
    expect(ops.slice(0, 13)).toEqual([
      'addElement',
      'addEmbed',
      'updateElement',
      'removeElement',
      'setText',
      'setRichText',
      'setFill',
      'move',
      'resize',
      'addPage',
      'setPage',
      'removePage',
      'fillFields',
    ])
    // arrange, format, tables and charts, animations, slides and document ops follow
    expect(ops).toEqual(
      expect.arrayContaining(['groupElements', 'addTable', 'addAnimation', 'setTransition']),
    )
    expect(guide.fingerprint).toMatch(/^[0-9a-f]{12}$/)
    expect((await run(['guide', 'design'])).stdout).toContain(
      'fillFields {values: {"<key>": string}, page?: n(≥0)|string}',
    )
    const names = TOOLS.map((t) => t.name)
    expect(names).toEqual(
      expect.arrayContaining(['design_read', 'design_apply', 'design_check', 'design_create']),
    )
    const typed = await loadTypedSchemas()
    // the MCP schema names no op; the guide lists them (agent-editors.md, Guides and the token budget)
    expect((typed['design-ops'].items as { properties: { op: unknown } }).properties.op).toEqual({
      type: 'string',
    })
  })
})

describe('design interactive elements', () => {
  it('design apply adds a number input and a result whose stored text is its value', async () => {
    const file = await blank(tempDir(), '1920x1080')
    const result = await apply(file, [
      { op: 'addNumberInput', page: 0, name: 'price', value: 20, id: 'price' },
      { op: 'addNumberInput', page: 0, name: 'qty', value: 3, id: 'qty' },
      { op: 'addResult', page: 0, formula: 'price * qty', prefix: '$', id: 'total' },
    ])
    expect(result.code, result.stdout).toBe(0)
    const els = (await read(file)).pages[0].elements as Record<string, unknown>[]
    expect(els.find((e) => e.id === 'qty')!.input).toMatchObject({ name: 'qty', value: '3' })
    expect(els.find((e) => e.id === 'total')).toMatchObject({
      text: '$60.00',
      calc: { formula: 'price * qty' },
    })
    const broken = await apply(file, [{ op: 'addResult', page: 0, formula: 'price * n' }])
    expect(broken.code).not.toBe(0)
    expect(broken.stdout).toMatch(/unknown name \\"n\\".*price, qty/)
  })
})

describe('design code elements', () => {
  it('design apply runs addCode and the guide describes it', async () => {
    // docs/spec/code-layer.md, 8
    const file = await blank(tempDir())
    const script = 'glad.render = (t) => glad.ctx.fillRect(0, 0, t, t)'
    const result = await apply(file, [{ op: 'addCode', page: 0, id: 'c', script }])
    expect(result.code, result.stdout).toBe(0)
    const el = (await read(file)).pages[0].elements[0] as Record<string, unknown>
    expect(el).toMatchObject({ id: 'c', type: 'code', runtime: 'canvas2d', script })
    const guide = await run(['guide', 'design', 'code', '--json'])
    expect(guide.code, guide.stdout).toBe(0)
    expect(guide.stdout).toContain('glad.render')
  })
})
