// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, ColorScheme } from '../types'

const exportHtml = vi.fn(async () => new Blob(['<html></html>'], { type: 'text/html' }))
vi.mock('./html/bundle', () => ({ exportHtml }))

const { htmlExport } = await import('./dialog-exports')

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
