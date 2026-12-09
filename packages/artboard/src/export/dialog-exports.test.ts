// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../model'
import type { ArtboardDocument, ColorScheme, Page } from '../types'

const exportHtml = vi.fn(async () => new Blob(['<html></html>'], { type: 'text/html' }))
vi.mock('./html/bundle', () => ({ exportHtml }))

const drawn = vi.hoisted(() => [] as { page: Page; flyThrough: unknown }[])
vi.mock('./rasterize', async (original) => ({
  ...(await original<typeof import('./rasterize')>()),
  rasterizePage: async (page: Page, _w: number, _h: number, o: { flyThrough?: unknown }) => {
    drawn.push({ page, flyThrough: o.flyThrough })
    return new Blob()
  },
}))

const { htmlExport, pagePicture } = await import('./dialog-exports')

const doc = { width: 1440, height: 900, pages: [] } as unknown as ArtboardDocument
const scheme = { light: {}, dark: {} } as unknown as ColorScheme

describe('htmlExport', () => {
  beforeEach(() => exportHtml.mockClear())

  it("passes a website's colour scheme from the given loader", async () => {
    const loadScheme = vi.fn(async () => scheme)
    await htmlExport(doc, 'site', 'site', { uiLang: 'en', loadScheme })
    expect(loadScheme).toHaveBeenCalledOnce()
    expect(exportHtml).toHaveBeenCalledWith(doc, 'site', expect.objectContaining({ scheme }))
  })

  it('does not load a scheme for a design, and survives a failing loader', async () => {
    const loadScheme = vi.fn(async () => scheme)
    await htmlExport(doc, 'poster', 'design', { uiLang: 'en', loadScheme })
    expect(loadScheme).not.toHaveBeenCalled()
    await htmlExport(doc, 'app', 'app', {
      uiLang: 'en',
      loadScheme: () => Promise.reject(new Error('offline')),
    })
    expect(exportHtml).toHaveBeenLastCalledWith(
      doc,
      'app',
      expect.not.objectContaining({ scheme: expect.anything() }),
    )
  })
})

describe('pagePicture', () => {
  it('a transparent picture leaves out the page fill, its picture and its fly-through', async () => {
    const page: Page = {
      ...createPage('#336699'),
      backgroundImage: { src: 'data:,', mode: 'fill' },
    }
    const deck = { ...createDocument({ width: 400, height: 300 }), pages: [page] }
    await pagePicture(deck, 0, { format: 'png' })
    await pagePicture(deck, 0, { format: 'png', clear: true })
    expect(drawn.map((d) => [d.page.background, !!d.page.backgroundImage])).toEqual([
      ['#336699', true],
      ['transparent', false],
    ])
    expect(drawn[1]!.flyThrough).toBeUndefined()
  })
})
