// SPDX-License-Identifier: Apache-2.0
// A Brush stroke waits for the media its brush names (docs/spec/image-editor.md, Brush engine ›
// Loading): its bitmap tip and the paper load first, and a file that cannot load is said.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GrayMap } from '../src/brush/grain'
import { TileEdit } from '../src/history'
import { blank } from '../src/pixels'

const loads: string[] = []
let fail = false
const failing = new Set<string>()
vi.mock('../src/brush/media', () => ({
  loadBrushMedia: async (id: string): Promise<GrayMap[]> => {
    loads.push(id)
    // a failing paper fails before a tip loads: a stroke made then would miss the tip
    if (failing.has(id)) throw new Error('offline')
    await new Promise((r) => setTimeout(r, 5))
    if (fail) throw new Error('offline')
    const map = { width: 8, height: 8, data: new Uint8Array(64).fill(255) }
    readyMedia.set(id as never, [map])
    return [map]
  },
}))

// the setup loaded the engine with the real loader (tests/stroke-engine.ts): load it again with this one
vi.resetModules()
const { readyMedia } = await import('../src/brush/ids')
const { beginStroke } = await import('../src/brush/begin')

const base = {
  mode: 'brush' as const,
  size: 20,
  opacity: 1,
  hardness: 0.7,
  color: [0, 0, 0] as [number, number, number],
}
const empty = { tip: {}, dynamics: {}, texture: {}, ink: {}, wet: {} }
const brush = (values: object) => ({ ...base, flow: 100, strength: 60, ...empty, ...values })

describe('beginStroke', () => {
  beforeEach(() => {
    loads.length = 0
    fail = false
    failing.clear()
    readyMedia.clear()
  })

  it('a stroke waits for its bitmap tip and paper', async () => {
    const p = blank(60, 60)
    const made = beginStroke(
      p,
      new TileEdit(() => p, 'brush'),
      base,
      brush({ tip: { shape: 'chalk' }, texture: { grain: 50 } }),
      'xuan',
      () => {},
    )
    expect(made).toBeInstanceOf(Promise)
    const stroke = await made
    expect(loads.sort()).toEqual(['chalk', 'xuan'])
    stroke.to(30, 30)
    stroke.finish()
    expect(p.data[(30 * 60 + 30) * 4 + 3]).toBeGreaterThan(0)
  })

  it('a paper that cannot load keeps the tip that did', async () => {
    failing.add('xuan')
    const p = blank(60, 60)
    let said = 0
    await beginStroke(
      p,
      new TileEdit(() => p, 'brush'),
      base,
      brush({ tip: { shape: 'chalk' }, texture: { grain: 50 } }),
      'xuan',
      () => said++,
    )
    expect(said).toBe(1)
    expect(readyMedia.has('chalk')).toBe(true)
  })

  it('a round brush with nothing to load starts at once', () => {
    const p = blank(20, 20)
    const made = beginStroke(p, new TileEdit(() => p, 'brush'), base, brush({}), 'xuan', () => {})
    expect(made).not.toBeInstanceOf(Promise)
    expect(loads).toEqual([])
  })

  it('a tip that cannot load is said and the stroke paints without it', async () => {
    fail = true
    const p = blank(60, 60)
    let said = 0
    const stroke = await beginStroke(
      p,
      new TileEdit(() => p, 'brush'),
      base,
      brush({ tip: { shape: 'chalk' } }),
      'smooth',
      () => said++,
    )
    expect(said).toBe(1)
    stroke.to(30, 30)
    stroke.finish()
    expect(p.data[(30 * 60 + 30) * 4 + 3]).toBe(255)
  })
})
