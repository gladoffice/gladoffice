// SPDX-License-Identifier: Apache-2.0
// The template gallery with the SVG editor's samples (docs/spec/svg-editor.md, Samples).
import type { TemplateLibrary, TemplateMeta } from '@gladoffice/artboard'
import type { SvgSample } from '@gladoffice/svg/samples'
import { describe, expect, it, vi } from 'vitest'
import { sampleFile, withSamples } from '../src/svg-samples'

const poster = { id: 'poster-a', name: 'Poster', category: 'poster' } as TemplateMeta
const library: TemplateLibrary = {
  index: [{ id: 'poster-a', category: 'poster' }],
  categories: ['poster'],
  loadCategory: vi.fn(async () => [poster]),
  load: vi.fn(),
  categoryLabel: (id) => (id === 'poster' ? 'Poster' : id),
  loadSearchResources: vi.fn(async () => ({ extras: {} })),
  loadNames: vi.fn(async () => ({ 'poster-a': 'Affiche' })),
}
const ball: SvgSample = {
  id: 'svg-ball',
  name: 'Bouncing ball',
  tags: ['ball', 'bounce', 'loop'],
  width: 640,
  height: 360,
  thumbTime: 0,
  author: 'Opus 5.5 high',
}

describe('the gallery with the samples', () => {
  it('adds the svg category and leaves the templates to the library', async () => {
    const gallery = withSamples(library, () => 'en', [ball])
    expect(gallery.index).toEqual([...library.index, { id: 'svg-ball', category: 'svg' }])
    expect(gallery.categories).toEqual(['poster', 'svg'])
    expect(gallery.categoryLabel!('svg')).toBe('SVG Vector')
    expect(withSamples(library, () => 'fr', [ball], () => 'SVG vectoriel').categoryLabel!('svg')).toBe(
      'SVG vectoriel',
    )
    expect(gallery.categoryLabel!('poster')).toBe('Poster')
    const [meta] = await gallery.loadCategory('svg')
    expect(meta).toMatchObject({ id: 'svg-ball', category: 'svg', name: 'Bouncing ball' })
    expect(meta!.thumb).toMatch(/\/svg-ball\.webp$/)
    expect(meta!.artwork).toMatch(/\/svg-ball\.svg$/)
    expect(await gallery.loadCategory('poster')).toEqual([poster])
    expect(await gallery.loadSearchResources!('svg')).toEqual({})
    expect(await gallery.loadNames!('poster', 'fr')).toEqual({ 'poster-a': 'Affiche' })
    expect(library.loadSearchResources).not.toHaveBeenCalledWith('svg')
  })

  it('is the library itself without samples', () => {
    expect(withSamples(library, () => 'en', [])).toBe(library)
  })

  it('a sample opens as a new svg file named after it', async () => {
    const meta = { ...ball, category: 'svg', palette: [], artwork: 'https://x/svg/svg-ball.svg' }
    const fetcher = vi.fn(async () => new Response('<svg/>'))
    const file = await sampleFile(meta as TemplateMeta, 'en', fetcher as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith('https://x/svg/svg-ball.svg')
    expect(file).toMatchObject({ name: 'Bouncing ball.svg', mimeType: 'image/svg+xml' })
    expect(new TextDecoder().decode(file.bytes)).toBe('<svg/>')
    const missing = vi.fn(async () => new Response('', { status: 404 }))
    await expect(sampleFile(meta as TemplateMeta, 'en', missing as typeof fetch)).rejects.toThrow(
      /HTTP 404/,
    )
  })
})
