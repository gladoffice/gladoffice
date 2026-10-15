// SPDX-License-Identifier: MIT
import { afterEach, expect, it, vi } from 'vitest'
import { familyFaces, refreshManifest } from './fetch.mjs'

afterEach(() => vi.unstubAllGlobals())

it('a Google refresh preserves separately sourced families', () => {
  const local = { slug: 'xiaolaisc', source: { version: 'v3.126' } }
  const manifest = { version: 1, families: { 'Xiaolai SC': local, Inter: { slug: 'inter' } } }
  expect(refreshManifest(manifest, false)).toEqual({
    version: 1,
    families: { 'Xiaolai SC': local },
  })
  expect(refreshManifest(manifest, true)).toBe(manifest)
})

it("static CJK families keep Google's unicode-range slices", async () => {
  const requests = []
  vi.stubGlobal('fetch', async (url, init) => {
    requests.push({ url, ua: init.headers['user-agent'] })
    return new Response(`
      @font-face { font-style: normal; font-weight: 400;
        src: url(https://fonts.gstatic.com/chinese.woff2); unicode-range: U+4E00-4E09; }
      /* latin */
      @font-face { font-style: normal; font-weight: 400;
        src: url(https://fonts.gstatic.com/latin.woff2); unicode-range: U+0000-00FF; }
    `)
  })
  const result = await familyFaces('Ma Shan Zheng', { w: [400] }, new Map([[400, 1]]), true)
  expect(requests).toHaveLength(1)
  expect(requests[0].ua).toContain('Chrome/')
  expect(result.faces.map((f) => f.unicodeRange)).toEqual(['U+4E00-4E09', 'U+0000-00FF'])
  expect(result.faces.map((f) => f.url)).toEqual([
    'https://fonts.gstatic.com/chinese.woff2',
    'https://fonts.gstatic.com/latin.woff2',
  ])
})

it('a selected refresh keeps hosted weights and reports an upstream whole face unchanged', async () => {
  const requests = []
  vi.stubGlobal('fetch', async (url) => {
    requests.push(url)
    if (url.includes('..')) return new Response('', { status: 400 })
    return new Response(`@font-face { font-style: normal; font-weight: 500;
      src: url(https://fonts.gstatic.com/whole.woff2); }`)
  })
  const result = await familyFaces(
    'Static CJK',
    { w: [400, 500, 700] },
    new Map([[400, 9]]),
    true,
    [500],
  )
  expect(requests[1]).toContain('wght@500&')
  expect(result.weights).toEqual([500])
  expect(result.faces).toHaveLength(1)
  expect(result.faces[0].unicodeRange).toBeUndefined()
})
