// SPDX-License-Identifier: MIT
import { afterEach, expect, it, vi } from 'vitest'
import {
  axisQuery,
  catalogAxes,
  faceList,
  familyFaces,
  hostedAxes,
  refreshManifest,
  stretchRange,
  upright,
} from './fetch.mjs'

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

it("a variable family is requested with its extra axes and italics in Google's tag order", () => {
  const axes = [
    ['wght', 100, 900],
    ['SOFT', 0, 100],
    ['opsz', 9, 144],
    ['WONK', 0, 1],
  ]
  expect(axisQuery('Fraunces', axes, null)).toBe(
    'family=Fraunces:opsz,wght,SOFT,WONK@9..144,100..900,0..100,0..1',
  )
  expect(axisQuery('Fraunces', axes, [100, 900])).toBe(
    'family=Fraunces:ital,opsz,wght,SOFT,WONK@0,9..144,100..900,0..100,0..1;1,9..144,100..900,0..100,0..1',
  )
  // the italic tuple takes Google's italic weights
  expect(
    axisQuery(
      'Archivo',
      [
        ['wght', 100, 900],
        ['wdth', 62, 125],
      ],
      [300, 700],
    ),
  ).toBe('family=Archivo:ital,wdth,wght@0,62..125,100..900;1,62..125,300..700')
  expect(axisQuery('League Gothic', [['wdth', 75, 100]], null)).toBe(
    'family=League+Gothic:wdth@75..100',
  )
})

it('hosts the width axis of every family but the Noto script families, and listed axes', () => {
  const info = { a: { wdth: [62, 125, 100], opsz: [9, 144, 14] } }
  expect(hostedAxes('Archivo', info)).toEqual([['wdth', 62, 125]])
  expect(hostedAxes('Noto Sans', info)).toEqual([])
  expect(hostedAxes('Fraunces', info)).toEqual([
    ['wdth', 62, 125],
    ['opsz', 9, 144],
  ])
  expect(hostedAxes('Lora', {})).toEqual([])
})

it('italic and width faces are recorded in faces.json and the manifest', () => {
  const byUrl = new Map([
    ['u1', { file: 'a.woff2', sha256: 'aa' }],
    ['u2', { file: 'b.woff2', sha256: 'bb' }],
  ])
  const list = faceList(
    [
      {
        url: 'u1',
        style: 'normal',
        weight: '100 900',
        stretch: '62% 125%',
        unicodeRange: 'U+0-FF',
      },
      {
        url: 'u2',
        style: 'italic',
        weight: '100 900',
        stretch: '62% 125%',
        unicodeRange: 'U+0-FF',
      },
    ],
    byUrl,
  )
  expect(list).toEqual({
    ranges: ['U+0-FF'],
    faces: [
      { weight: [100, 900], stretch: [62, 125], file: 'a.woff2', sha256: 'aa', r: 0 },
      { weight: [100, 900], italic: true, stretch: [62, 125], file: 'b.woff2', sha256: 'bb', r: 0 },
    ],
  })
  expect(stretchRange('100%')).toBeUndefined()
})

it('an oblique-range face is hosted as upright', () => {
  expect(upright('oblique 0deg 15deg')).toBe(true)
  expect(upright('normal')).toBe(true)
  expect(upright('italic')).toBe(false)
  const list = faceList(
    [{ url: 'u', style: 'oblique 0deg 15deg', weight: '300 1000' }],
    new Map([['u', { file: 'r.woff2', sha256: 'rr' }]]),
  )
  expect(list.faces[0].italic).toBeUndefined()
})

it("the catalog takes Google's axes besides wght and its italic weights", () => {
  const out = catalogAxes(
    [
      { f: 'Archivo', w: [400] },
      { f: 'Gone', w: [400], a: {} },
    ],
    {
      familyMetadataList: [
        {
          family: 'Archivo',
          axes: [
            { tag: 'wdth', min: 62, max: 125, defaultValue: 100 },
            { tag: 'wght', min: 100, max: 900, defaultValue: 400 },
          ],
          fonts: { 400: {}, '400i': {}, '700i': {} },
        },
      ],
    },
  )
  expect(out).toEqual([
    { f: 'Archivo', w: [400], a: { wdth: [62, 125, 100] }, iw: [400, 700] },
    { f: 'Gone', w: [400] },
  ])
})

it('a static family refused or reduced as a range is requested by weight, with italics', async () => {
  const requests = []
  vi.stubGlobal('fetch', async (url) => {
    requests.push(url)
    // Google drops the upright tuple of a static family's range
    if (url.includes('..'))
      return new Response(`/* latin */ @font-face { font-style: italic; font-weight: 400;
        src: url(https://fonts.gstatic.com/i.woff2); unicode-range: U+0000-00FF; }`)
    return new Response(`
      /* latin */ @font-face { font-style: normal; font-weight: 400;
        src: url(https://fonts.gstatic.com/r.woff2); unicode-range: U+0000-00FF; }
      /* latin */ @font-face { font-style: italic; font-weight: 400;
        src: url(https://fonts.gstatic.com/i.woff2); unicode-range: U+0000-00FF; }`)
  })
  const result = await familyFaces(
    'Cardo',
    { w: [400, 700], iw: [400] },
    new Map([[400, 1]]),
    false,
    undefined,
    true,
  )
  expect(result.variable).toBe(false)
  expect(requests[1]).toContain('ital,wght@0,400;0,700;1,400&')
  expect(result.faces.map((f) => f.style)).toEqual(['normal', 'italic'])
})
