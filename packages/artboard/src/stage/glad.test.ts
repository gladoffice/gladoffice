// SPDX-License-Identifier: Apache-2.0
// A continuous stage in the .glad file and in templates (docs/spec/slides-stage.md, 1 and 4.1).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { gladSchema } from '../export/glad-schema'
import { newNotes } from '../export/glad-files'
import { readGlad, writeGlad } from '../export/glad-package'
import { createDocument, createPage, createShape, docFromTemplate } from '../utils/factory'
import type { ArtboardDocument, Template } from '../types'
import type { StripStage } from '../types-stage'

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

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Stage', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [
    { id: 's1', background: '#ffffff', elements: [] },
    { id: 's2', background: '#ffffff', elements: [] },
  ]
  doc.stage = {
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

describe('the stage in the .glad file', () => {
  it('a stage saves to .glad as a core field and opens with its stops and items', async () => {
    const bytes = await writeGlad(deck())
    const json = JSON.parse(strFromU8(unzipSync(bytes)['document.json']!))
    // a core field, never under `app`; the stop that is gone was pruned on save
    expect(json.stage.kind).toBe('strip')
    expect(json.app?.stage).toBeUndefined()
    expect(Object.keys(json.stage.stops)).toEqual(['s1', 's2'])
    const notes = newNotes()
    const opened = await readGlad(bytes, notes)
    expect(notes.resets).toEqual([])
    const stage = opened.stage as StripStage
    expect(stage.stops).toEqual({ s1: { duration: 900 }, s2: { gap: 2400, ease: 'settle' } })
    expect(stage.items).toEqual([
      { id: 'c1', stop: 's2', dx: 300, role: 'coin', asset: 'coin', y: 120 },
    ])
    expect(stage.assets).toEqual({ coin: SVG })
    // the model in memory keeps its stray entries until the save
    expect(deck().stage!.stops!.gone).toBeDefined()
  })

  it("a website page's stage keeps its sections' stops; a design drops a stage", async () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 900 })
    site.kind = 'site'
    const section = { ...createShape(), id: 'sec1', role: 'section' as const }
    site.pages = [{ id: 'home', background: '#ffffff', elements: [section] }]
    site.pages[0]!.stage = { kind: 'road', theme: 'neon', stops: { sec1: { bend: 0.5 }, x: {} } }
    const opened = await readGlad(await writeGlad(site))
    expect(opened.pages[0]!.stage).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { sec1: { bend: 0.5 } },
    })

    const design = createDocument({ name: 'Poster', width: 800, height: 600 })
    design.kind = 'design'
    design.stage = { kind: 'road', theme: 'neon' }
    expect((await readGlad(await writeGlad(design))).stage).toBeUndefined()
  })

  it("the reader keeps a video's stage and drops a design's", async () => {
    const video = deck()
    video.kind = 'video'
    const opened = await readGlad(await writeGlad(video))
    expect(opened.kind).toBe('video')
    expect(opened.stage?.kind).toBe('strip')
    expect(Object.keys(opened.stage!.stops!)).toEqual(['s1', 's2'])
    expect(schemaErrors(await writeGlad(video))).toEqual([])
  })

  it('a video template keeps its stage', () => {
    const t = {
      id: 'stage-video',
      name: 'Stage video',
      category: 'video',
      width: 1920,
      height: 1080,
      pages: [createPage(), createPage()],
    } as unknown as Template
    const [, b] = t.pages.map((p) => p.id)
    t.stage = { kind: 'road', theme: 'neon', stops: { [b!]: { bend: 0.4 } } }
    const doc = docFromTemplate(t)
    expect(doc.kind).toBe('video')
    expect(doc.stage).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { [doc.pages[1]!.id]: { bend: 0.4 } },
    })
  })

  it('the JSON Schema accepts a file with a stage and the reader opens it', async () => {
    const bytes = await writeGlad(deck())
    expect(schemaErrors(bytes)).toEqual([])
    const bad = deck()
    ;(bad.stage as StripStage).ground = 3
    // the reader clamps what the schema refuses
    expect(schemaErrors(await writeGlad(bad))).not.toEqual([])
    expect(((await readGlad(await writeGlad(bad))).stage as StripStage).ground).toBe(0.95)
  })

  it('a template with a stage opens with its stage and stops', () => {
    const t = {
      id: 'stage-deck',
      name: 'Stage deck',
      category: 'presentation',
      width: 1920,
      height: 1080,
      pages: [createPage(), createPage()],
    } as unknown as Template
    const [a, b] = t.pages.map((p) => p.id)
    t.stage = {
      kind: 'strip',
      theme: 'meadow',
      stops: { [a!]: { duration: 800 }, [b!]: { gap: 2000 } },
      items: [{ id: 'c', stop: b!, dx: 10, role: 'coin' }],
    }
    const doc = docFromTemplate(t)
    const [na, nb] = doc.pages.map((p) => p.id)
    expect(doc.stage).toEqual({
      kind: 'strip',
      theme: 'meadow',
      stops: { [na!]: { duration: 800 }, [nb!]: { gap: 2000 } },
      items: [{ id: 'c', stop: nb, dx: 10, role: 'coin' }],
    })
    // the template's own data is untouched
    expect(Object.keys(t.stage.stops!)).toEqual([a, b])

    // a website page's stage, its stops the page's sections
    const section = { ...createShape(), id: 'sec', role: 'section' as const }
    const site = {
      id: 'stage-site',
      name: 'Stage site',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [section],
          stage: { kind: 'road', theme: 'neon', stops: { sec: { bend: 1 } } },
        },
      ],
    } as unknown as Template
    const opened = docFromTemplate(site)
    const page = opened.pages[0]!
    expect(page.stage).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { [page.elements[0]!.id]: { bend: 1 } },
    })
  })
})
