// SPDX-License-Identifier: Apache-2.0
// The SVG Vector editor's way to the SVG assets (docs/spec/svg-editor.md, SVG assets).
import { describe, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { openSvgAsset, svgAssetFile } from '../src/svg-assets'

const ball = { id: 'svg-ball', name: 'Balle', url: 'https://x/svg/svg-ball.svg' }

describe('SVG assets as new documents', () => {
  it('New from asset opens an asset in a new SVG tab', async () => {
    const fetcher = vi.fn(async () => new Response('<svg/>'))
    const opened: OfficeFile[] = []
    const tab = { saveAsFirst: false }
    await openSvgAsset(ball, (file) => (opened.push(file), tab), fetcher as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith('https://x/svg/svg-ball.svg')
    expect(opened[0]).toMatchObject({ name: 'Balle.svg', mimeType: 'image/svg+xml' })
    expect(new TextDecoder().decode(opened[0]!.bytes)).toBe('<svg/>')
    // a new document: its first save asks where
    expect(tab.saveAsFirst).toBe(true)
  })

  it('an asset that cannot be fetched opens nothing', async () => {
    const missing = vi.fn(async () => new Response('', { status: 404 }))
    await expect(svgAssetFile(ball, missing as typeof fetch)).rejects.toThrow(/HTTP 404/)
  })
})
