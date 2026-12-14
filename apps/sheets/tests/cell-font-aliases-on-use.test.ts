// SPDX-License-Identifier: Apache-2.0
// The grid's alias faces load when a cell uses their family, not before the workbook opens
// (docs/spec/fonts.md, Sheets): WebKit looks up each local() name in turn, ~50 ms a name,
// so the whole table held a sheet's open for 12 s.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeFace {
  static made: FakeFace[] = []
  settle: (ok: boolean) => void = () => {}
  private readonly loaded: Promise<unknown>
  constructor(
    readonly family: string,
    readonly source: string,
  ) {
    this.loaded = new Promise((resolve, reject) => {
      this.settle = (ok) => (ok ? resolve(this) : reject(new Error('no face')))
    })
    this.loaded.catch(() => {})
    FakeFace.made.push(this)
  }
  load() {
    return this.loaded
  }
}

let added: FakeFace[]

beforeEach(() => {
  FakeFace.made = []
  added = []
  vi.resetModules()
  vi.stubGlobal('FontFace', FakeFace)
  vi.stubGlobal('document', { fonts: { add: (face: FakeFace) => added.push(face) } })
})

afterEach(() => vi.unstubAllGlobals())

/** whether `promise` has settled, asked after pending callbacks ran */
function settled(promise: Promise<unknown>) {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true),
  )
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    return done
  }
}

const fallback = () => import('../src/renderer/cell-font-fallback')

describe('alias faces on use', () => {
  it('an unused alias never blocks open: opening registers only the text dingbats face', async () => {
    const { registerCellDingbats } = await fallback()
    const open = settled(registerCellDingbats())
    expect(FakeFace.made.map((face) => face.family)).toEqual(['Cell Text Dingbats'])
    expect(await open()).toBe(false)
    FakeFace.made[0]!.settle(true)
    expect(await open()).toBe(true)
  })

  it('only a used alias is loaded and awaited, once', async () => {
    const { loadCellFontAlias } = await fallback()
    const first = settled(loadCellFontAlias('cambria'))
    const again = loadCellFontAlias('Cambria')
    expect(added.length).toBeGreaterThan(0)
    expect(added.every((face) => face.family === 'Cambria')).toBe(true)
    const cambria = [...added]
    expect(await first()).toBe(false)
    // a face that cannot load leaves the fallback face; the open goes on
    for (const face of cambria) face.settle(false)
    expect(await first()).toBe(true)
    await again
    expect(added).toEqual(cambria)
  })

  it('a family the table does not know registers nothing', async () => {
    const { loadCellFontAlias } = await fallback()
    await loadCellFontAlias('Pacifico')
    expect(FakeFace.made).toEqual([])
  })

  it('a gated alias probes for the genuine font first, then registers its substitute', async () => {
    const { loadCellFontAlias } = await fallback()
    const load = settled(loadCellFontAlias('Calibri Light'))
    const probes = FakeFace.made.filter((face) => face.family === '__gladoffice-font-probe')
    expect(probes.length).toBeGreaterThan(0)
    expect(added).toEqual([])
    for (const probe of probes) probe.settle(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(added.length).toBeGreaterThan(0)
    expect(added.every((face) => face.family === 'Calibri Light')).toBe(true)
    expect(await load()).toBe(false)
    for (const face of added) face.settle(true)
    expect(await load()).toBe(true)
  })
})
