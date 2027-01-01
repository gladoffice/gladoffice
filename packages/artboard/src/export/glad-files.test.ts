// SPDX-License-Identifier: Apache-2.0
// The JSON files of a .glad package, schema 6 (docs/spec/editors/design.md, The .glad file;
// docs/format/glad.md): the page order apart from the pages, the `app` objects, the minor
// version and the reader's notes.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { GLADOFFICE_MIME } from './formats'
import { gladJsonEntries, readGlad, writeGlad } from './glad-package'
import { newNotes, packageJson, pageNames } from './glad-files'
import { opaqueElement } from './glad-unknown'
import { createMedia } from '../media/media'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import type { ArtboardDocument } from '../types'
import { packageOf } from '../../tests/glad-package-of'

function deck(pages = 8): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  while (doc.pages.length < pages) doc.pages.push(createPage())
  doc.pages.forEach((page, n) =>
    page.elements.push(
      createText({ text: `Slide ${n + 1}`, fontSize: 64 }),
      createShape({ x: 100, y: 300, fill: '#224466' }),
    ),
  )
  return doc
}

/** the package's JSON files by path, as text */
const filesOf = (bytes: Uint8Array) =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes))
      .filter(([path]) => path.endsWith('.json'))
      .map(([path, data]) => [path, strFromU8(data)]),
  )

/** the lines of `after` that `before` does not have, counted with repeats */
function changedLines(before: string, after: string): string[] {
  const left = new Map<string, number>()
  for (const line of before.split('\n')) left.set(line, (left.get(line) ?? 0) + 1)
  return after.split('\n').filter((line) => {
    const n = left.get(line) ?? 0
    if (n) left.set(line, n - 1)
    return !n
  })
}

/** a schema 6 document in the file's shape with its pages inline (`packageOf` splits it) */
const fileDoc = (page: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  schema: 6,
  name: 'F',
  width: 100,
  height: 100,
  pages: [{ id: 'p1', ...page }],
  ...more,
})

describe('.glad schema 6 files', () => {
  it('document.json lists the pages and each page is its own file pages/<id>.json', async () => {
    const doc = deck(3)
    const files = filesOf(await writeGlad(doc))
    const ids = doc.pages.map((page) => page.id)
    expect(Object.keys(files).sort()).toEqual(
      ['document.json', ...ids.map((id) => `pages/${id}.json`)].sort(),
    )
    const document = JSON.parse(files['document.json']!)
    expect(document.pages).toEqual(ids)
    expect(document.schema).toBe(6)
    expect(document).not.toHaveProperty('minor')
    // one page name a line
    for (const id of ids) expect(files['document.json']).toMatch(new RegExp(`\\n    "${id}",?\\n`))
    const page = JSON.parse(files[`pages/${ids[1]}.json`]!)
    expect(page.id).toBe(ids[1])
    expect(page.elements).toHaveLength(2)
    expect(await readGlad(await writeGlad(doc))).toEqual(await readGlad(await writeGlad(doc)))
  })

  it('moving a page changes at most two lines of document.json and no page file', async () => {
    const doc = deck(8)
    const before = filesOf(await writeGlad(doc))
    const [moved] = doc.pages.splice(6, 1)
    doc.pages.splice(2, 0, moved!)
    const after = filesOf(await writeGlad(doc))
    for (const path of Object.keys(before))
      if (path !== 'document.json') expect(after[path], path).toBe(before[path])
    expect(
      changedLines(before['document.json']!, after['document.json']!).length,
    ).toBeLessThanOrEqual(2)
    expect((await readGlad(packageOfFiles(after))).pages.map((p) => p.id)).toEqual(
      doc.pages.map((p) => p.id),
    )
  })

  it('editing a page changes only its file', async () => {
    const doc = deck(4)
    const before = filesOf(await writeGlad(doc))
    Object.assign(doc.pages[2]!.elements[1]!, { fill: '#aa0000' })
    const after = filesOf(await writeGlad(doc))
    const changed = Object.keys(after).filter((path) => after[path] !== before[path])
    expect(changed).toEqual([`pages/${doc.pages[2]!.id}.json`])
  })

  it("GladOffice's own fields are written in app objects and read back", async () => {
    const doc = deck(1)
    doc.template = 'harbour-01'
    doc.guides = [{ orient: 'v', pos: 40 }]
    doc.pages[0]!.role = 'title'
    doc.pages[0]!.custom = ['transition']
    Object.assign(doc.pages[0]!.elements[0]!, { role: 'title', custom: ['fontSize'] })
    doc.pages[0]!.elements.push({ ...createImage({}), picture: 'harbour.webp', slot: 'picture' })
    const bytes = await writeGlad(doc)
    const files = filesOf(bytes)
    const document = JSON.parse(files['document.json']!)
    expect(document.app).toEqual({ guides: [{ orient: 'v', pos: 40 }], template: 'harbour-01' })
    expect(document).not.toHaveProperty('template')
    const page = JSON.parse(files[`pages/${doc.pages[0]!.id}.json`]!)
    expect(page.app).toEqual({ custom: ['transition'], role: 'title' })
    expect(page.elements[0].app).toEqual({ custom: ['fontSize'], role: 'title' })
    expect(page.elements[0]).not.toHaveProperty('role')
    expect(page.elements[2].app).toEqual({ picture: 'harbour.webp', slot: 'picture' })
    // an element with none has no app object
    expect(page.elements[1]).not.toHaveProperty('app')
    const read = await readGlad(bytes)
    expect(read.template).toBe('harbour-01')
    expect(read.pages[0]!.role).toBe('title')
    expect(read.pages[0]!.elements[0]).toMatchObject({ role: 'title', custom: ['fontSize'] })
  })

  it("a canvas fly-through's decoration elements keep their own fields in app objects too", async () => {
    const doc = deck(1)
    const ring = { ...createShape({ x: 10, y: 10 }), deco: 'drawing' as const }
    doc.flyThrough = {
      kind: 'canvas',
      decorations: [{ element: ring }],
    } as ArtboardDocument['flyThrough']
    const bytes = await writeGlad(doc)
    const document = JSON.parse(filesOf(bytes)['document.json']!)
    expect(document.flyThrough.decorations[0].element.app).toEqual({ deco: 'drawing' })
    expect(document.flyThrough.decorations[0].element).not.toHaveProperty('deco')
    const read = await readGlad(bytes)
    expect(read.flyThrough).toMatchObject({ decorations: [{ element: { deco: 'drawing' } }] })
  })

  it('an app field outside app, or an unknown field inside it, is refused with its file and path', async () => {
    const shape = { id: 's', type: 'shape', x: 0, y: 0, width: 10, height: 10 }
    await expect(
      readGlad(packageOf(fileDoc({ elements: [{ ...shape, role: 'title' }] }))),
    ).rejects.toThrow(
      'Not a valid .glad design file: unknown field pages/p1.json: elements[0].role (belongs in "app")',
    )
    await expect(
      readGlad(packageOf(fileDoc({ elements: [{ ...shape, app: { note: 1 } }] }))),
    ).rejects.toThrow('unknown field pages/p1.json: elements[0].app.note')
    await expect(readGlad(packageOf(fileDoc({ elements: [] }, { template: 'x' })))).rejects.toThrow(
      'unknown field document.json: template (belongs in "app")',
    )
    await expect(
      readGlad(packageOf(fileDoc({ elements: [{ ...shape, note: 1 }] }))),
    ).rejects.toThrow('unknown field pages/p1.json: elements[0].note;')
  })

  it('a page id that is not a file name gets a hashed file name that follows the page', async () => {
    const names = pageNames(['plan the day', 'Intro', 'intro', 'ok-1'])
    expect(names[0]).toMatch(/^page-[0-9a-f]{8}$/)
    expect(names[1]).toBe('Intro')
    expect(names[2]).toMatch(/^page-[0-9a-f]{8}$/)
    expect(names[3]).toBe('ok-1')
    expect(pageNames(['ok-1', 'plan the day'])[1]).toBe(names[0])
    const doc = deck(2)
    doc.pages[0]!.id = 'plan the day'
    const bytes = await writeGlad(doc)
    expect(Object.keys(filesOf(bytes))).toContain(`pages/${names[0]}.json`)
    expect((await readGlad(bytes)).pages[0]!.id).toBe('plan the day')
  })

  it('a page file the list does not name, a missing one, or a name listed twice is refused', async () => {
    const files = new Map(gladJsonEntries(deck(2)))
    const document = JSON.parse(files.get('document.json')!)
    const [first, second] = document.pages as string[]
    const zip = (edit: (m: Map<string, string>) => void) => {
      const copy = new Map(files)
      edit(copy)
      return packageOfFiles(Object.fromEntries(copy))
    }
    const listed = (pages: string[]) => (m: Map<string, string>) =>
      m.set('document.json', JSON.stringify({ ...document, pages }))
    await expect(readGlad(zip(listed([first!])))).rejects.toThrow(
      `pages/${second}.json is not a page document.json lists`,
    )
    await expect(readGlad(zip((m) => m.delete(`pages/${second}.json`)))).rejects.toThrow(
      `pages lists ${second}, but pages/${second}.json is missing`,
    )
    await expect(readGlad(zip(listed([first!, second!, first!])))).rejects.toThrow(
      `pages lists ${first} twice`,
    )
    await expect(readGlad(zip(listed(['../x'])))).rejects.toThrow('which is not a page file name')
    await expect(
      readGlad(zip((m) => m.set(`pages/${first}.json`, '{"id": "p", "elements": [}'))),
    ).rejects.toThrow(`pages/${first}.json is not JSON`)
  })

  // docs/spec/editors/design-slide-tools.md, Present button and its menu
  it('show loop survives a save, and a malformed one is dropped', async () => {
    const doc = deck(2)
    doc.show = { loop: true }
    expect((await readGlad(await writeGlad(doc))).show).toEqual({ loop: true })
    const files = new Map(gladJsonEntries(deck(2)))
    const document = JSON.parse(files.get('document.json')!)
    for (const show of [{ loop: 'false' }, { loop: 1 }, 'loop', null, { loop: false }]) {
      files.set('document.json', JSON.stringify({ ...document, show }))
      const back = await readGlad(packageOfFiles(Object.fromEntries(files)))
      expect(back.show, JSON.stringify(show)).toBeUndefined()
    }
  })

  it('where a website was published survives a save as minor 1', async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    doc.site = { title: 'Bakery' }
    const minor = () => JSON.parse(new Map(gladJsonEntries(doc)).get('document.json')!).minor
    expect(minor()).toBeUndefined()
    doc.site.publish = { cloudflare: { account: 'a'.repeat(32), name: 'bakery' } }
    expect(minor()).toBe(1)
    expect((await readGlad(await writeGlad(doc))).site).toEqual(doc.site)
  })

  it('a .glad with the new roles keeps alt, post and the standard pages', async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    doc.site = { standardPages: { article: true } }
    const page = doc.pages[0]!
    page.role = 'article'
    // a draft stays a draft on reopening, or the next export would publish it
    page.post = {
      date: '2026-11-27',
      author: 'Ana',
      category: 'Studio',
      tags: ['clay'],
      excerpt: 'Wheel day.',
      draft: true,
    }
    page.elements = [
      createImage({ id: 'pic', src: '', role: 'picture', alt: 'A potter at the wheel' }),
      createText({ id: 'c', role: 'legal', text: '© 2026' }),
      { ...createShape({ id: 'band' }), role: 'section', section: 'newsletter' } as never,
    ]
    const files = gladJsonEntries(doc)
    // the fields need no minor version: everything lands in 6.0 before Alpha
    expect(JSON.parse(files.get('document.json')!)).not.toHaveProperty('minor')
    const back = await readGlad(await writeGlad(doc))
    const p = back.pages[0]!
    expect(p.role).toBe('article')
    expect(p.post).toEqual(page.post)
    expect(back.site?.standardPages).toEqual({ article: true })
    expect(p.elements.map((e) => [e.role, (e as { alt?: string }).alt])).toEqual([
      ['picture', 'A potter at the wheel'],
      ['legal', undefined],
      ['section', undefined],
    ])
  })

  it('a file with a slide timeline is minor 1 and any other minor 0', async () => {
    const documentJson = async () => JSON.parse(filesOf(await writeGlad(doc))['document.json']!)
    const doc = createDocument({ width: 100, height: 100 })
    expect(await documentJson()).not.toHaveProperty('minor')
    const timeline = { length: 3000, segments: [{ start: 0, notes: 'a' }, { start: 1000 }] }
    doc.pages[0]!.timeline = timeline
    expect(await documentJson()).toMatchObject({ schema: 6, minor: 1 })
    const notes = newNotes()
    const back = await readGlad(await writeGlad(doc), notes)
    expect(back.pages[0]!.timeline).toEqual(timeline)
    expect(notes).toEqual(newNotes())
  })

  it.each([
    [
      "that stands still over its scene's transition",
      { muted: true as const, still: true as const },
    ],
    ['that is a recorded voice', { voice: true as const }],
  ])('a clip %s is kept, as minor 1', async (_, clip) => {
    const doc = deck(1)
    const src = 'data:video/webm;base64,GkXfowEAAAAAAAAf'
    doc.pages[0]!.elements = [
      { ...createMedia({ kind: 'video', src, mimeType: 'video/webm' }), clip },
    ]
    const bytes = await writeGlad(doc)
    expect(JSON.parse(filesOf(bytes)['document.json']!).minor).toBe(1)
    expect((await readGlad(bytes)).pages[0]!.elements).toMatchObject([{ clip }])
  })

  it('a recorded talk survives a save and a malformed one is dropped', async () => {
    const doc = deck(2)
    const [a, b] = doc.pages.map((page) => page.id)
    doc.recording = {
      duration: 9200,
      voice: [{ src: 'data:audio/webm;base64,GkXfowEAAAAAAAAf', at: 0, duration: 9200 }],
      camera: {
        clips: [{ src: 'data:video/webm;base64,GkXfowEAAAAAAAAf', at: 20, duration: 9180 }],
        corner: 'top-left',
        size: 'large',
        shape: 'round',
        hidden: [b!],
      },
      slides: [
        { page: a!, at: 0, clicks: [2100], on: [{ at: 3000, id: 'x' }] },
        { page: b!, at: 6300 },
        { page: a!, at: 7000, back: true },
      ],
      screens: [{ at: 8000, end: 9200, color: 'black' }],
      ink: [{ page: a!, at: 100, end: 400, gone: 900, d: 'M10 20 L30 40' }],
      laser: [
        [
          [1000, 10, 20],
          [1100, 12, 20],
        ],
      ],
    }
    const bytes = await writeGlad(doc)
    const document = JSON.parse(filesOf(bytes)['document.json']!)
    // the clips are files of their own, and the file says it needs the version that knows a talk
    expect(document.recording.voice[0].src).toMatch(/^media\/[0-9a-f]{16}\.weba$/)
    expect(document.recording.camera.clips[0].src).toMatch(/^media\/[0-9a-f]{16}\.webm$/)
    expect(document.minor).toBe(1)
    const notes = newNotes()
    expect((await readGlad(bytes, notes)).recording).toEqual(doc.recording)
    expect(notes).toMatchObject({ resets: [], unknown: [] })
    doc.recording.slides[1]!.at = 9300
    expect(await readGlad(await writeGlad(doc))).not.toHaveProperty('recording')
  })

  it('a newer minor opens with the fields it does not know dropped and says so', async () => {
    const shape = { id: 's', type: 'shape', x: 0, y: 0, width: 10, height: 10 }
    const newer = fileDoc(
      { elements: [{ ...shape, sparkle: 3, app: { glow2: 1 } }], pauses: [1200] },
      { minor: 2, slideTimeline: [] },
    )
    const notes = newNotes()
    const doc = await readGlad(packageOf(newer), notes)
    expect(notes.newer).toEqual({ schema: 6, minor: 2 })
    expect(notes.ignored).toEqual(
      expect.arrayContaining([
        'document.json: slideTimeline',
        'pages/p1.json: pauses',
        'pages/p1.json: elements[0].sparkle',
        'pages/p1.json: elements[0].app.glow2',
      ]),
    )
    expect(doc.pages[0]!.elements).toHaveLength(1)
    expect(doc).not.toHaveProperty('minor')
    // also for a caller that asks for no notes, as the CLI's conversions do
    expect((await readGlad(packageOf(newer))).pages).toHaveLength(1)
    // the same unknown field in a file of this minor is refused
    await expect(readGlad(packageOf({ ...newer, minor: 0 }))).rejects.toThrow('unknown field')
    await expect(readGlad(packageOf({ ...newer, minor: -1 }))).rejects.toThrow('minor is not')
  })

  it('a file is minor 1 only when it uses a field minor 1 brought', async () => {
    const at = { x: 0, y: 0, width: 10, height: 10 }
    const shape = (more = {}) => ({ id: 's', type: 'shape', ...at, ...more })
    const group = (children: unknown[], more = {}) => ({
      ...{ id: 'g', type: 'group', ...at, children },
      ...more,
    })
    const step = { effect: 'fade', duration: 500, delay: 0, order: 0, trigger: 'click' }
    const kept = { ...step, pptxPreset: 'entr:10:0' }
    const diagram = { layout: 'basic-list', nodes: [{ id: 'n', text: 'One', level: 0 }] }
    const master = { id: 'm', name: 'M', kind: 'master', page: { id: 'mp', elements: [] } }
    const layout = { id: 'l', name: 'L', kind: 'layout', page: { id: 'lp', elements: [] } }
    const minor = (elements: unknown[], more = {}) =>
      JSON.parse(packageJson(fileDoc({ elements }, more)).get('document.json')!).minor
    expect(minor([shape({ animation: step }), group([shape()])])).toBeUndefined()
    expect(minor([], { masters: [master, layout] })).toBeUndefined()
    expect(minor([group([shape()], { diagram })])).toBe(1)
    expect(minor([group([group([shape()], { diagramParts: { s: 'n' } })])])).toBe(1)
    expect(minor([shape({ animation: kept })])).toBe(1)
    // alternative text on what is no picture
    expect(minor([group([shape()], { alt: 'Two boxes' })])).toBe(1)
    expect(minor([{ id: 'c', type: 'chart', ...at, alt: '' }])).toBe(1)
    expect(minor([{ id: 'i', type: 'image', ...at, alt: 'A lake' }])).toBeUndefined()
    expect(minor([{ id: 'i', type: 'image', ...at, alt: 'x'.repeat(251) }])).toBe(1)
    // on a fly-through's canvas and in its scene too
    const smartArt = { element: group([shape()], { diagram }) }
    expect(minor([], { flyThrough: { kind: 'canvas', decorations: [smartArt] } })).toBe(1)
    expect(minor([], { flyThrough: { kind: 'fixed', objects: [smartArt] } })).toBe(1)
    // an unknown element's own field of that name is not ours
    const unknown = { type: 'flowchart', diagram: 'A --> B' }
    expect(minor([{ ...unknown, [opaqueElement]: { original: unknown } }])).toBeUndefined()
    expect(minor([shape({ animations: [step, kept] })])).toBe(1)
    const copy = { ...layout, copyOf: { id: 'x', elements: {} } }
    expect(minor([], { masters: [master, copy] })).toBe(1)
    const onMaster = { ...master, page: { id: 'mp', elements: [group([], { diagram })] } }
    expect(minor([], { masters: [onMaster] })).toBe(1)
    // Hide background graphics, which a file from before leaves out and opens the same without
    const hiding = fileDoc({ elements: [], hidesGraphics: true })
    expect(JSON.parse(packageJson(hiding).get('document.json')!).minor).toBe(1)
    expect((await readGlad(packageOf(hiding))).pages[0]!.hidesGraphics).toBe(true)
    expect((await readGlad(packageOf(fileDoc({ elements: [] })))).pages[0]).not.toHaveProperty(
      'hidesGraphics',
    )
    // this version knows the minor it writes: the file is not a newer one
    const notes = newNotes()
    await readGlad(packageOf(fileDoc({ elements: [shape({ animation: kept })] })), notes)
    expect(notes.newer).toBeUndefined()
  })

  it('the reader names each value it resets or drops in its notes', async () => {
    const text = { id: 't', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'Hi' }
    const notes = newNotes()
    const doc = await readGlad(
      packageOf(fileDoc({ elements: [{ ...text, fontSize: 'huge', opacity: 7, color: 42 }] })),
      notes,
    )
    expect(doc.pages[0]!.elements[0]).toMatchObject({ fontSize: 24, opacity: 1, color: '#000000' })
    expect(notes.resets).toEqual(
      expect.arrayContaining([
        'pages/p1.json: elements[0].fontSize: "huge" was reset to 24',
        'pages/p1.json: elements[0].opacity: 7 was reset to 1',
        'pages/p1.json: elements[0].color: 42 was reset to "#000000"',
      ]),
    )
    // a file GladOffice wrote resets nothing
    const clean = newNotes()
    await readGlad(await writeGlad(deck(3)), clean)
    expect(clean.resets).toEqual([])
  })

  it('renaming the document changes one line, and no file name carries the name', async () => {
    const doc = deck(2)
    const before = filesOf(await writeGlad(doc))
    doc.name = 'Renamed'
    const after = filesOf(await writeGlad(doc))
    expect(Object.keys(after)).toEqual(Object.keys(before))
    expect(changedLines(before['document.json']!, after['document.json']!)).toEqual([
      '  "name": "Renamed",',
    ])
  })
})

/** a package of exactly these JSON files */
function packageOfFiles(files: Record<string, string>): Uint8Array {
  const zip: Zippable = { mimetype: [strToU8(GLADOFFICE_MIME), { level: 0 }] }
  for (const [path, text] of Object.entries(files)) zip[path] = strToU8(text)
  return zipSync(zip)
}
