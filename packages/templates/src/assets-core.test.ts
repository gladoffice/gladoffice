// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ASSET_NAME_RE,
  checkAsset,
  imageSize,
  loadAssets,
  svgProblems,
} from '../scripts/assets-core.mjs'

// 1×1 images (well-known minimal encodings)
const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const WEBP_1x1 = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
)

function fixture(files: Record<string, Buffer | string>, manifest: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), 'artboard-assets-'))
  mkdirSync(join(root, 'img'))
  mkdirSync(join(root, 'src'))
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body)
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({ version: 1, assets: manifest }))
  return loadAssets(root)
}

const entry = (over: Record<string, unknown> = {}) => ({
  kind: 'illustration',
  method: 'api',
  generator: 'test',
  author: 'Test Model',
  license: 'CC0-1.0',
  createdAt: '2026-10-05',
  width: 1,
  height: 1,
  bytes: WEBP_1x1.length,
  prompt: 'a dot',
  ...over,
})

describe('asset names', () => {
  it('accepts lowercase slugs with an image extension only', () => {
    expect(ASSET_NAME_RE.test('tidal-marsh-dawn.webp')).toBe(true)
    expect(ASSET_NAME_RE.test('Tidal.webp')).toBe(false)
    expect(ASSET_NAME_RE.test('x.gif')).toBe(false)
    expect(ASSET_NAME_RE.test('../x.webp')).toBe(false)
  })
})

describe('imageSize', () => {
  it('reads png and webp headers', () => {
    expect(imageSize(PNG_1x1, 'a.png')).toEqual({ width: 1, height: 1 })
    expect(imageSize(WEBP_1x1, 'a.webp')).toEqual({ width: 1, height: 1 })
  })
  it('reads svg width/height or viewBox', () => {
    expect(imageSize(Buffer.from('<svg viewBox="0 0 1600 900"></svg>'), 'a.svg')).toEqual({
      width: 1600,
      height: 900,
    })
  })
})

describe('svgProblems', () => {
  it('rejects scripts, handlers, foreignObject and external hrefs', () => {
    expect(svgProblems('<svg><script>x</script></svg>')).not.toEqual([])
    expect(svgProblems('<svg onload="x()"></svg>')).not.toEqual([])
    expect(svgProblems('<svg><foreignObject/></svg>')).not.toEqual([])
    expect(svgProblems('<svg><image href="https://x/y.png"/></svg>')).not.toEqual([])
    expect(
      svgProblems('<svg><use href="#a"/><image href="data:image/png;base64,AA"/></svg>'),
    ).toEqual([])
  })
})

describe('svgProblems: known bypass forms', () => {
  it('rejects handlers after a slash, unquoted and animated hrefs, CSS urls and imports', () => {
    for (const bad of [
      '<svg/onload="alert(1)"></svg>',
      '<svg><a href=javascript:alert(1)><rect/></a></svg>',
      '<svg><a><set attributeName="href" to="javascript:alert(1)"/><rect/></a></svg>',
      '<svg><rect style="fill:url(https://evil.example/x.svg#p)"/></svg>',
      '<svg><style>@import "https://evil.example/x.css";</style></svg>',
    ])
      expect(svgProblems(bad), bad).not.toEqual([])
  })
  it('still accepts local fragment and data references', () => {
    expect(
      svgProblems('<svg><rect fill="url(#grad)" style="filter:url(#soft)"/><use href="#a"/></svg>'),
    ).toEqual([])
  })
})

describe('checkAsset', () => {
  it('passes a registered, in-budget file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, { 'dot.webp': entry() })
    expect(checkAsset('dot.webp', a)).toEqual([])
  })
  it('fails a missing file', () => {
    const a = fixture({}, { 'dot.webp': entry() })
    expect(checkAsset('dot.webp', a).join()).toMatch(/missing file/)
  })
  it('fails an unregistered file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, {})
    expect(checkAsset('dot.webp', a).join()).toMatch(/not registered/)
  })
  it('requires a prompt for api/native and a source for code', () => {
    const a = fixture(
      { 'img/a.webp': WEBP_1x1, 'img/b.webp': WEBP_1x1 },
      {
        'a.webp': entry({ prompt: undefined }),
        'b.webp': entry({ method: 'code', prompt: undefined, source: 'src/nope.html' }),
      },
    )
    expect(checkAsset('a.webp', a).join()).toMatch(/prompt/)
    expect(checkAsset('b.webp', a).join()).toMatch(/source/)
  })
  it('names a code source but reads it only where the unpublished sources are', () => {
    // the public checkout has no assets/src/ (IMAGES.md, Pictures outside git)
    const a = fixture(
      { 'img/a.webp': WEBP_1x1, 'img/b.webp': WEBP_1x1 },
      {
        'a.webp': entry({ method: 'code', prompt: undefined, source: 'src/nope.html' }),
        'b.webp': entry({ method: 'code', prompt: undefined }),
      },
    )
    rmSync(join(a.root, 'src'), { recursive: true })
    expect(checkAsset('a.webp', a)).toEqual([])
    expect(checkAsset('b.webp', a).join()).toMatch(/source/)
  })
  it('fails when manifest bytes/size disagree with the file', () => {
    const a = fixture({ 'img/dot.webp': WEBP_1x1 }, { 'dot.webp': entry({ bytes: 5, width: 9 }) })
    expect(checkAsset('dot.webp', a).join()).toMatch(/bytes|width/)
  })
  it('fails an oversize raster', () => {
    const big = Buffer.concat([WEBP_1x1, Buffer.alloc(400_001)])
    const a = fixture({ 'img/big.webp': big }, { 'big.webp': entry({ bytes: big.length }) })
    expect(checkAsset('big.webp', a).join()).toMatch(/too large/)
  })
  it("the manifest's pixelated is true only on a pixel-art PNG", () => {
    const pixel = { medium: 'pixel-art', bytes: PNG_1x1.length }
    const a = fixture(
      { 'img/a.png': PNG_1x1, 'img/b.png': PNG_1x1, 'img/c.png': PNG_1x1, 'img/d.webp': WEBP_1x1 },
      {
        'a.png': entry({ ...pixel, pixelated: true }),
        'b.png': entry({ ...pixel, pixelated: false }),
        'c.png': entry({ bytes: PNG_1x1.length, medium: 'flat-vector', pixelated: true }),
        'd.webp': entry({ medium: 'pixel-art', pixelated: true }),
      },
    )
    expect(checkAsset('a.png', a)).toEqual([])
    for (const name of ['b.png', 'c.png', 'd.webp'])
      expect(checkAsset(name, a).join(), name).toMatch(/pixelated/)
  })
})
