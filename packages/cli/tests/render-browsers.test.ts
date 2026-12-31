// SPDX-License-Identifier: Apache-2.0
// A long deck's page pictures in two browsers (docs/spec/native-compute.md, Page pictures).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { serializeDesign } from '../src/formats/design'
import { drawOn, renderDesignToPngs } from '../src/formats/design-render'
import { DiagramBrowser } from '../src/formats/diagrams'
import { tempDir } from './helpers'

describe('page pictures in two browsers', () => {
  it('pages come back in their order, each browser drawing one at a time', async () => {
    const busy = new Map([
      ['a', 0],
      ['b', 0],
    ])
    const used = new Set<string>()
    const waits = [6, 0, 3, 1, 5, 0, 2]
    const drawn = await drawOn([...busy.keys()], waits, async (browser, ms) => {
      busy.set(browser, busy.get(browser)! + 1)
      expect(busy.get(browser)).toBe(1)
      used.add(browser)
      await new Promise((resolve) => setTimeout(resolve, ms))
      busy.set(browser, busy.get(browser)! - 1)
      return ms
    })
    expect(drawn).toEqual(waits)
    expect(used.size).toBe(2)
  })

  it('a failure is thrown after the page the other browser is at, and nothing starts after it', async () => {
    const ended: number[] = []
    let begun!: () => void
    const otherBegun = new Promise<void>((resolve) => (begun = resolve))
    const drawing = drawOn(['a', 'b'], [0, 1, 2, 3], async (_browser, item) => {
      if (item === 0) {
        await otherBegun
        throw new Error('page failed')
      }
      begun()
      await new Promise((resolve) => setTimeout(resolve, 5))
      ended.push(item)
    })
    await expect(drawing).rejects.toThrow('page failed')
    expect(ended).toEqual([1])
  })
})

describe('the browsers of one render', () => {
  afterEach(() => vi.restoreAllMocks())

  /** a stand-in browser; `failOn`: the page it cannot draw */
  const fake = (failOn?: number) => {
    const browser = {
      pages: [] as number[],
      close: vi.fn(async () => {}),
      limit: (work: Promise<unknown>) => work,
      evaluate: async (expression: string) => {
        if (expression.startsWith('gladofficeUseFonts')) return []
        const page = /^gladofficeRenderPage\(globalThis\.gladofficeDoc, (\d+)\)/.exec(expression)
        if (!page) return 0
        if (Number(page[1]) === failOn) throw new Error('page failed')
        browser.pages.push(Number(page[1]))
        await new Promise((resolve) => setTimeout(resolve, 1))
        return { width: 40, height: 30 }
      },
      screenshot: async () => new Uint8Array([1]),
    }
    return browser
  }

  async function deck(count: number) {
    const dir = tempDir()
    const doc: ArtboardDocument = createDocument({ width: 40, height: 30 })
    const [page] = doc.pages
    doc.pages = Array.from({ length: count }, (_, i) => ({
      ...structuredClone(page!),
      id: `p${i}`,
      elements: [createText({ id: `t${i}`, x: 0, y: 0, width: 40, height: 20, text: 'Hi' })],
    }))
    const file = join(dir, 'deck.glad')
    writeFileSync(file, await serializeDesign(doc))
    return { file, outDir: join(dir, 'shots') }
  }

  const render = ({ file, outDir }: { file: string; outDir: string }, limit = 4) =>
    renderDesignToPngs(
      file,
      { cwd: outDir, env: process.env },
      { outDir, scale: 1, log: () => {} },
      () => 'chrome',
      limit,
    )

  const launches = (...made: (ReturnType<typeof fake> | Error)[]) => {
    const launch = vi.spyOn(DiagramBrowser, 'launch')
    for (const one of made)
      if (one instanceof Error) launch.mockRejectedValueOnce(one)
      else launch.mockResolvedValueOnce(one as unknown as DiagramBrowser)
    return launch
  }

  it('a long deck is drawn by two browsers and listed in page order', async () => {
    const [a, b] = [fake(), fake()]
    const launch = launches(a, b)
    const { files } = await render(await deck(24))
    expect(launch).toHaveBeenCalledTimes(2)
    expect(files.map((f) => f.page)).toEqual([...Array(24).keys()])
    expect(a.pages.length).toBeGreaterThan(0)
    expect(b.pages.length).toBeGreaterThan(0)
    expect([...a.pages, ...b.pages].sort((x, y) => x - y)).toEqual([...Array(24).keys()])
    expect(a.close).toHaveBeenCalledOnce()
    expect(b.close).toHaveBeenCalledOnce()
  })

  it('a short deck, or little memory, takes one browser', async () => {
    const launch = launches(fake(), fake())
    await render(await deck(23))
    await render(await deck(24), 1)
    expect(launch).toHaveBeenCalledTimes(2)
  })

  it('a second browser that does not start leaves every page to the first', async () => {
    const a = fake()
    launches(a, new Error('no memory'))
    expect((await render(await deck(24))).files).toHaveLength(24)
    expect(a.pages).toHaveLength(24)
  })

  it('a page that fails ends the render and closes both browsers', async () => {
    const [a, b] = [fake(3), fake(3)]
    launches(a, b)
    await expect(render(await deck(24))).rejects.toThrow('page failed')
    expect(a.close).toHaveBeenCalledOnce()
    expect(b.close).toHaveBeenCalledOnce()
  })
})
