// SPDX-License-Identifier: Apache-2.0
// The SVG Vector editor's way to the SVG assets (docs/spec/svg-editor.md, SVG assets).
import { describe, expect, it, vi } from 'vitest'
import { svgAssetFile } from '../src/svg-assets'

const ball = { id: 'svg-ball', name: 'Balle', url: 'https://x/svg/svg-ball.svg' }

describe('SVG assets as new documents', () => {
  it('an asset is a file named after it in the reader\'s language', async () => {
    const fetcher = vi.fn(async () => new Response('<svg/>'))
    const file = await svgAssetFile(ball, fetcher as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith('https://x/svg/svg-ball.svg')
    expect(file).toMatchObject({ name: 'Balle.svg', mimeType: 'image/svg+xml' })
    expect(new TextDecoder().decode(file.bytes)).toBe('<svg/>')
  })

  it('an asset that cannot be fetched opens nothing', async () => {
    const missing = vi.fn(async () => new Response('', { status: 404 }))
    await expect(svgAssetFile(ball, missing as typeof fetch)).rejects.toThrow(/HTTP 404/)
  })
})
