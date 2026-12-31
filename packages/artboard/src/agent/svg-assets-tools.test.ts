// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The SVG assets tools of the artboard agent (docs/spec/svg-editor.md, SVG assets).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, GroupElement, ImageElement } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { svgAssetHits } from './svg-asset-tools'
import { createArtboardAgentSurface } from './surface'

function design(): ArtboardDocument {
  const doc = createDocument({ name: 'Poster', width: 1080, height: 1350 })
  doc.pages[0]!.elements = [
    Object.assign(createText({ text: 'Hello world', fontFamily: 'Inter', fontSize: 40 }), {
      id: 'title',
    }),
    Object.assign(createImage({ src: '', x: 0, y: 400, width: 600, height: 400 }), {
      id: 'photo',
    }),
  ]
  return doc
}

function open() {
  editor.loadDoc(design())
  const agent = createArtboardAgentSurface({})
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  let n = 0
  const call = async (name: string, input: Record<string, unknown>) =>
    value(await agent.execute({ runId: 'r', call: { id: `c${++n}`, name, input } }))
  return { agent, value, call }
}
const out = (result: ToolExecution) => JSON.parse(result.output) as Record<string, any>

describe('the SVG assets tools', () => {
  it('svg_asset_search finds assets by name and tag', async () => {
    const { agent, value, call } = open()
    const names = value(await agent.inspect({})).manifest.tools.map((t) => t.name)
    // offered in every build, with or without an image library
    expect(names).toEqual(expect.arrayContaining(['svg_asset_search', 'svg_asset_insert']))
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const found = out(await call('svg_asset_search', { query: 'bouncing ball' }))
    expect(found.assets[0]).toMatchObject({ id: 'svg-bouncing-ball', animated: true })
    expect(found.assets[0].aspect).toBeGreaterThan(0)
    const icons = out(await call('svg_asset_search', { query: 'icons', limit: 2 }))
    expect(icons.assets).toHaveLength(2)
    expect((await call('svg_asset_search', {})).isError).toBe(true)
  })

  it('svg_asset_insert places an asset as one undo step', async () => {
    const { agent, value, call } = open()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="9" height="9"/></svg>'
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(svg))
    try {
      const steps = editor.past.length
      const done = out(await call('svg_asset_insert', { asset: 'svg-bouncing-ball', width: 400 }))
      expect(done).toMatchObject({ applied: true, asset: 'svg-bouncing-ball' })
      const el = editor.doc.pages[0]!.elements.find((e) => e.id === done.id) as ImageElement
      expect(el).toMatchObject({
        type: 'image',
        width: 400,
        height: 200,
        x: 340,
        name: 'Bouncing ball',
      })
      expect(el.src).toMatch(/^data:image\/svg\+xml;base64,/)
      expect(editor.past.length).toBe(steps + 1)
      expect((await call('svg_asset_insert', { asset: 'svg-nope' })).isError).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it('svg_asset_insert puts an asset into an image element', async () => {
    const { agent, value, call } = open()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="9" height="9"/></svg>'
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(svg))
    try {
      const count = editor.doc.pages[0]!.elements.length
      const done = out(await call('svg_asset_insert', { asset: 'svg-icon-bell', id: 'photo' }))
      expect(done).toMatchObject({ applied: true, id: 'photo' })
      expect(editor.doc.pages[0]!.elements.length).toBe(count)
      const photo = editor.doc.pages[0]!.elements.find((e) => e.id === 'photo') as ImageElement
      expect(photo).toMatchObject({ naturalAspect: 1, cropScale: 1, width: 600, height: 400 })
      expect(photo.src).toMatch(/^data:image\/svg\+xml;base64,/)
      expect(
        (await call('svg_asset_insert', { asset: 'svg-icon-bell', id: 'title' })).isError,
      ).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it('svg_asset_insert with a motion inserts moving parts', async () => {
    const { agent, value, call } = open()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const svg = readFileSync(
      resolve(
        process.cwd(),
        '../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg',
      ),
      'utf8',
    )
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(svg))
    try {
      const insert = (input: object) =>
        call('svg_asset_insert', { asset: 'svg-icon-bell', ...input })
      const done = out(await insert({ motion: 'walk', width: 400, x: 10, y: 20 }))
      expect(done).toMatchObject({ applied: true, asset: 'svg-icon-bell' })
      expect(done.travel).toBeGreaterThan(0)
      const group = editor.doc.pages[0]!.elements.at(-1) as GroupElement
      expect(group).toMatchObject({ id: done.id, type: 'group' })
      expect(group.x).toBeGreaterThanOrEqual(10)
      expect(group.children.some((c) => c.animations?.[0]?.effect === 'keyframes')).toBe(true)
      const unknown = await insert({ motion: 'fly' })
      expect(unknown.isError).toBe(true)
      expect(unknown.output).toContain('walk')
      expect((await insert({ motion: 'walk', id: 'photo' })).isError).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it("a hit lists an asset's ready motions", async () => {
    const base = { tags: [], width: 1, height: 1, library: true }
    const list = [
      { ...base, id: 'fan', name: 'Fan', rig: 'parts', view: 'side', motions: ['turn'] },
      { ...base, id: 'man', name: 'Man', rig: 'humanoid-v1', view: 'front' },
      { ...base, id: 'cup', name: 'Cup', rig: 'none', view: 'side' },
    ]
    const samples = {
      loadSvgAssets: async () => list,
      searchSvgAssets: (assets: unknown[]) => assets,
      prepareSvgNames: async () => {},
    } as unknown as Parameters<typeof svgAssetHits>[0]
    // only where svg_asset_insert takes a motion
    expect((await svgAssetHits(samples, { query: 'x' }, 'en'))!.assets[0]).not.toHaveProperty(
      'motions',
    )
    const hits = (await svgAssetHits(samples, { query: 'x' }, 'en', true))!.assets
    expect(hits[0]!.motions).toEqual(['turn'])
    expect(hits[1]!.motions).toEqual(['idle', 'wave', 'talk'])
    expect(hits[2]).not.toHaveProperty('motions')
  })

  // second review of names first: the names index keys on the list, built once a language
  it('repeated searches in a language reuse one asset list', async () => {
    const asset = { id: 'dog', name: 'Dog', tags: [], width: 1, height: 1, library: true }
    const samples = {
      loadSvgAssets: vi.fn(async (_lang: string) => [asset]),
      searchSvgAssets: vi.fn((assets: unknown[]) => assets),
      prepareSvgNames: vi.fn(async () => {}),
    } as unknown as Parameters<typeof svgAssetHits>[0]
    await svgAssetHits(samples, { query: 'dog', limit: 1 }, 'en')
    await svgAssetHits(samples, { query: 'dog', limit: 1 }, 'en')
    const calls = vi.mocked(samples.searchSvgAssets).mock.calls
    expect(calls[1]![0]).toBe(calls[0]![0])
    expect(samples.loadSvgAssets).toHaveBeenCalledTimes(1)
    await svgAssetHits(samples, { query: 'chien', limit: 1 }, 'fr')
    expect(vi.mocked(samples.loadSvgAssets).mock.calls.map(([lang]) => lang)).toEqual(['en', 'fr'])
  })

  // third review: the samples alone mean the library could not be fetched: try again
  it('a list without the library is loaded again on the next search', async () => {
    const sample = { id: 'cat', name: 'Cat', tags: [], width: 1, height: 1 }
    const samples = {
      loadSvgAssets: vi.fn(async (_lang: string) => [sample]),
      searchSvgAssets: vi.fn((assets: unknown[]) => assets),
      prepareSvgNames: vi.fn(async () => {}),
    } as unknown as Parameters<typeof svgAssetHits>[0]
    await svgAssetHits(samples, { query: 'cat', limit: 1 }, 'en')
    await svgAssetHits(samples, { query: 'cat', limit: 1 }, 'en')
    expect(samples.loadSvgAssets).toHaveBeenCalledTimes(2)
  })
})
