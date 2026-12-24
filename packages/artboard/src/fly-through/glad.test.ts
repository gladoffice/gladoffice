// SPDX-License-Identifier: Apache-2.0
// A fly-through in the .glad file and in templates (docs/spec/fly-through.md, 1 and 4.1).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { gladSchema } from '../export/glad-schema'
import { newNotes } from '../export/glad-files'
import { readGlad, writeGlad } from '../export/glad-package'
import { createDocument, createPage, createShape, docFromTemplate } from '../utils/factory'
import type { ArtboardDocument, Template } from '../types'
import type {
  FixedFlyThrough,
  SpaceFlyThrough,
  FlyThroughBackLayer,
  StripFlyThrough,
} from '../types-fly-through'

const ID = 'https://gladoffice.com/schema/glad.json'
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
ajv.addSchema(gladSchema(ID))
const root = ajv.getSchema(ID)!
const pageFile = ajv.compile({ $ref: `${ID}#/$defs/page` })

function schemaErrors(bytes: Uint8Array): string[] {
  const errors: string[] = []
  for (const [path, data] of Object.entries(unzipSync(bytes))) {
    if (!path.endsWith('.json')) continue
    const validate = path === 'document.json' ? root : pageFile
    if (!validate(JSON.parse(strFromU8(data))))
      errors.push(`${path}: ${ajv.errorsText(validate.errors)}`)
  }
  return errors
}

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>'
// A GLB with only its asset version (docs/spec/fly-through.md, 9.1).
const GLB =
  'data:model/gltf-binary;base64,Z2xURgIAAAAwAAAAHAAAAEpTT057ImFzc2V0Ijp7InZlcnNpb24iOiIyLjAifX0g'

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'FlyThrough', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [
    { id: 's1', background: '#ffffff', elements: [] },
    { id: 's2', background: '#ffffff', elements: [] },
  ]
  doc.flyThrough = {
    kind: 'strip',
    theme: 'meadow',
    ground: 0.8,
    stops: { s1: { duration: 900 }, s2: { gap: 2400, ease: 'settle' }, gone: { gap: 1 } },
    items: [
      { id: 'c1', stop: 's2', dx: 300, role: 'coin', asset: 'coin', y: 120 },
      { id: 'c2', stop: 'gone', dx: 0, role: 'block' },
    ],
    assets: { coin: SVG },
  }
  return doc
}

describe('the fly-through in the .glad file', () => {
  it('the reader drops a scene object whose element fails its check', async () => {
    const doc = deck()
    const sun = {
      ...createShape({ fill: '#ffcc00' }),
      id: 'sun',
      x: 10,
      y: 20,
      width: 100,
      height: 100,
    }
    doc.flyThrough = {
      kind: 'fixed',
      backdrop: '#102030',
      later: { kept: true },
      objects: [
        { element: sun, states: { s2: { x: 400, fill: '#000000' }, gone: { x: 1 } } },
        { element: { ...sun, id: 'bad', type: 'group' } as never },
      ],
    } as never
    // the schema takes the good one; the reader drops the bad one
    const good = structuredClone(doc)
    ;(good.flyThrough as FixedFlyThrough).objects!.pop()
    expect(schemaErrors(await writeGlad(good))).toEqual([])
    const bytes = await writeGlad(doc)
    const read = (await readGlad(bytes)).flyThrough as FixedFlyThrough & { later?: unknown }
    expect(read.later).toEqual({ kept: true })
    expect(read.objects!.map((o) => o.element.id)).toEqual(['sun'])
    expect(read.objects![0]!.states).toEqual({ s2: { x: 400, fill: '#000000' } })
  })

  it('a space fly-through saves to .glad and opens with its boards, views, objects and environment', async () => {
    const doc = deck()
    const flyThrough: SpaceFlyThrough = {
      kind: 'space',
      seed: 42,
      show: 'behind',
      follow: 8,
      stops: {
        s1: { board: { at: [1, 2, 3], turn: [0, 10, 0], scale: 2 } },
        s2: {
          view: { eye: [0, 500, 1500], target: [0, 100, 0], fov: 50 },
          globe: { lat: 48.86, lon: 2.35, name: 'Paris' },
        },
      },
      objects: [
        {
          id: 'planet',
          body: 'planet-x',
          pose: { at: [100, 0, -1000] },
          poses: { s2: { at: [200, 0, -1000], motion: 'orbit' } },
        },
        {
          id: 'model',
          src: GLB,
          bounds: { center: [0, 1, 0], radius: 2 },
          pose: { at: [0, 0, 0] },
        },
      ],
      environment: {
        sky: 'aurora',
        fog: null,
        clouds: [{ kind: 'plumes', count: 21 }],
        field: { layers: [{ kind: 'glow' }] },
      },
    }
    doc.flyThrough = structuredClone(flyThrough)
    doc.pages[1]!.hidden = true
    doc.flyThrough.stops!.gone = { board: { at: [0, 0, 1] } }
    doc.flyThrough.objects![0]!.poses!.gone = { at: [0, 0, 1] }

    const bytes = await writeGlad(doc)
    expect(schemaErrors(bytes)).toEqual([])
    const files = unzipSync(bytes)
    const json = JSON.parse(strFromU8(files['document.json']!))
    expect(json.flyThrough.stops).not.toHaveProperty('gone')
    expect(json.flyThrough.objects[0].poses).not.toHaveProperty('gone')
    const modelPath = json.flyThrough.objects[1].src as string
    expect(modelPath).toMatch(/^media\/.*\.glb$/)
    expect(files[modelPath]).toBeDefined()
    expect((await readGlad(bytes)).flyThrough).toStrictEqual(flyThrough)
    expect(doc.flyThrough.objects![0]!.poses).toHaveProperty('gone')
  })

  it("a fly-through's layers save to .glad and open as they were", async () => {
    const doc = deck()
    const PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
    doc.flyThrough = {
      kind: 'canvas',
      boards: { s1: { x: 960, y: 540, shape: 'circle' } },
      layers: [
        { colors: ['#0a1a3a', '#335577'] },
        { asset: 'band', depth: 0.4, height: 0.3, mirror: true, name: 'Hills' },
        { src: PNG, depth: 1.3, repeat: 'none', align: 'top', lift: 0.1, opacity: 0.8 },
        // a field this version does not know is kept
        {
          pieces: { assets: ['band'], every: 900, lift: [0, 0.1] },
          depth: 0.2,
          future: 1,
        } as FlyThroughBackLayer,
      ],
      assets: { band: SVG },
    }
    const bytes = await writeGlad(doc)
    expect(schemaErrors(bytes)).toEqual([])
    const opened = await readGlad(bytes)
    expect(opened.flyThrough).toStrictEqual(doc.flyThrough)
  })

  it('a fly-through saves to .glad as a core field and opens with its stops and items', async () => {
    const bytes = await writeGlad(deck())
    const json = JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
    // a core field, never under `app`; the stop that is gone was pruned on save
    expect(json.flyThrough.kind).toBe('strip')
    expect(json.app?.flyThrough).toBeUndefined()
    expect(Object.keys(json.flyThrough.stops)).toEqual(['s1', 's2'])
    const notes = newNotes()
    const opened = await readGlad(bytes, notes)
    expect(notes.resets).toEqual([])
    const flyThrough = opened.flyThrough as StripFlyThrough
    expect(flyThrough.stops).toEqual({ s1: { duration: 900 }, s2: { gap: 2400, ease: 'settle' } })
    expect(flyThrough.items).toEqual([
      { id: 'c1', stop: 's2', dx: 300, role: 'coin', asset: 'coin', y: 120 },
    ])
    expect(flyThrough.assets).toEqual({ coin: SVG })
    // the model in memory keeps its stray entries until the save
    expect(deck().flyThrough!.stops!.gone).toBeDefined()
  })

  it("a website page's fly-through keeps its sections' stops; a design drops a fly-through", async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 900 })
    site.kind = 'site'
    const section = { ...createShape(), id: 'sec1', role: 'section' as const }
    site.pages = [{ id: 'home', background: '#ffffff', elements: [section] }]
    site.pages[0]!.flyThrough = {
      kind: 'road',
      theme: 'circuit',
      foreground: 'car',
      stops: { sec1: { bend: 0.5, rise: -250 }, x: {} },
    }
    const bytes = await writeGlad(site)
    expect(schemaErrors(bytes)).toEqual([])
    const opened = await readGlad(bytes)
    expect(opened.pages[0]!.flyThrough).toEqual({
      kind: 'road',
      theme: 'circuit',
      foreground: 'car',
      stops: { sec1: { bend: 0.5, rise: -250 } },
    })

    const design = createDocument({ name: 'Poster', width: 800, height: 600 })
    design.kind = 'design'
    design.flyThrough = { kind: 'road', theme: 'neon' }
    expect((await readGlad(await writeGlad(design))).flyThrough).toBeUndefined()
  })

  it("the reader keeps a video's fly-through and drops a design's", async () => {
    const video = deck()
    video.kind = 'video'
    const opened = await readGlad(await writeGlad(video))
    expect(opened.kind).toBe('video')
    expect(opened.flyThrough?.kind).toBe('strip')
    expect(Object.keys(opened.flyThrough!.stops!)).toEqual(['s1', 's2'])
    expect(schemaErrors(await writeGlad(video))).toEqual([])
  })

  it('a video template keeps its fly-through', () => {
    const t = {
      id: 'fly-through-video',
      name: 'Fly-through video',
      category: 'video',
      width: 1920,
      height: 1080,
      pages: [createPage(), createPage()],
    } as unknown as Template
    const [, b] = t.pages.map((p) => p.id)
    t.flyThrough = { kind: 'road', theme: 'neon', stops: { [b!]: { bend: 0.4 } } }
    const doc = docFromTemplate(t)
    expect(doc.kind).toBe('video')
    expect(doc.flyThrough).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { [doc.pages[1]!.id]: { bend: 0.4 } },
    })
  })

  it('the JSON Schema accepts a file with a fly-through and the reader opens it', async () => {
    const bytes = await writeGlad(deck())
    expect(schemaErrors(bytes)).toEqual([])
    const bad = deck()
    ;(bad.flyThrough as StripFlyThrough).ground = 3
    // the reader clamps what the schema refuses, and so does the writer
    const written = await writeGlad(bad)
    expect(schemaErrors(written)).toEqual([])
    expect(((await readGlad(written)).flyThrough as StripFlyThrough).ground).toBe(0.95)
  })

  it('a template with a fly-through opens with its fly-through and stops', () => {
    const t = {
      id: 'fly-through-deck',
      name: 'Fly-through deck',
      category: 'presentation',
      width: 1920,
      height: 1080,
      pages: [createPage(), createPage()],
    } as unknown as Template
    const [a, b] = t.pages.map((p) => p.id)
    t.flyThrough = {
      kind: 'strip',
      theme: 'meadow',
      stops: { [a!]: { duration: 800 }, [b!]: { gap: 2000 } },
      items: [{ id: 'c', stop: b!, dx: 10, role: 'coin' }],
    }
    const doc = docFromTemplate(t)
    const [na, nb] = doc.pages.map((p) => p.id)
    expect(doc.flyThrough).toEqual({
      kind: 'strip',
      theme: 'meadow',
      stops: { [na!]: { duration: 800 }, [nb!]: { gap: 2000 } },
      items: [{ id: 'c', stop: nb, dx: 10, role: 'coin' }],
    })
    // the template's own data is untouched
    expect(Object.keys(t.flyThrough.stops!)).toEqual([a, b])

    // a website page's fly-through, its stops the page's sections
    const section = { ...createShape(), id: 'sec', role: 'section' as const }
    const site = {
      id: 'fly-through-site',
      name: 'Fly-through site',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [section],
          flyThrough: { kind: 'road', theme: 'neon', stops: { sec: { bend: 1 } } },
        },
      ],
    } as unknown as Template
    const opened = docFromTemplate(site)
    const page = opened.pages[0]!
    expect(page.flyThrough).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { [page.elements[0]!.id]: { bend: 1 } },
    })
  })
})

it('round-trips a road with foreground boards and validates its decorations as page elements', async () => {
  const doc = deck()
  const shape = createShape({ id: 'good' })
  doc.flyThrough = {
    kind: 'road',
    theme: 'night',
    slides: 'canvas',
    boards: { s1: { x: 100, y: 200 }, gone: { x: 300, y: 400 } },
    decorations: [{ element: shape }],
  }
  expect(schemaErrors(await writeGlad(doc))).toEqual([])
  doc.flyThrough.decorations!.push({ element: { ...shape, id: 'bad', type: 'group' } as never })
  const read = await readGlad(await writeGlad(doc))
  expect(read.flyThrough?.slides).toBe('canvas')
  expect(read.flyThrough?.boards).toEqual({ s1: { x: 100, y: 200 } })
  expect(read.flyThrough?.decorations?.map(({ element }) => element.id)).toEqual(['good'])
})
