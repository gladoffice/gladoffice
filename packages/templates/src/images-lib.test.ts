// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import {
  assertNewName,
  assertNewSource,
  generationCacheKey,
  registerAsset,
  withRecord,
} from '../tools/images/lib.mjs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const WEBP_1x1 = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
)
const root = () => {
  const r = tempDir('artboard-img-')
  mkdirSync(join(r, 'img'))
  writeFileSync(join(r, 'manifest.json'), '{"version":1,"assets":{}}')
  return r
}
const base = {
  kind: 'illustration',
  method: 'api',
  generator: 'x',
  author: 'M',
  license: 'CC0-1.0',
  createdAt: '2026-10-05',
  prompt: '潮汐 · 夜明け',
}

describe('registerAsset', () => {
  it('writes the file and a manifest entry with measured size/bytes, UTF-8 intact', () => {
    const r = root()
    const e = registerAsset('img2-dot.webp', WEBP_1x1, base, { root: r })
    expect(e).toMatchObject({ width: 1, height: 1, bytes: WEBP_1x1.length })
    const m = JSON.parse(readFileSync(join(r, 'manifest.json'), 'utf8'))
    expect(m.assets['img2-dot.webp'].prompt).toBe('潮汐 · 夜明け')
  })
  it('keeps every other manifest record in its place, unsorted ones too', () => {
    const r = root()
    writeFileSync(
      join(r, 'manifest.json'),
      JSON.stringify({ version: 1, assets: { 'm.webp': {}, 'c.webp': {}, 'x.webp': {} } }),
    )
    registerAsset('img2-d.webp', WEBP_1x1, base, { root: r })
    const m = JSON.parse(readFileSync(join(r, 'manifest.json'), 'utf8'))
    expect(Object.keys(m.assets)).toEqual(['img2-d.webp', 'm.webp', 'c.webp', 'x.webp'])
  })
  it('replaces a picture that is a read-only hard link to the fetched store, and leaves the store', () => {
    const r = root()
    const store = join(r, 'store.webp')
    writeFileSync(store, 'pinned')
    chmodSync(store, 0o444)
    linkSync(store, join(r, 'img', 'dot.webp'))
    registerAsset('dot.webp', WEBP_1x1, base, { root: r, force: true })
    expect(readFileSync(join(r, 'img', 'dot.webp')).equals(WEBP_1x1)).toBe(true)
    expect(readFileSync(store, 'utf8')).toBe('pinned')
  })
  it('refuses to overwrite without force, and rejects bad names', () => {
    const r = root()
    registerAsset('img2-dot.webp', WEBP_1x1, base, { root: r })
    expect(() => assertNewName('img2-dot.webp', { root: r })).toThrow(/exists/)
    expect(() => assertNewName('Bad Name.webp', { root: r })).toThrow(/name/)
    expect(() => assertNewName('img2-dot.webp', { root: r, force: true })).not.toThrow()
  })
  it('puts a new picture on the open picture site only', () => {
    // docs/spec/architecture.md, Pictures site: img0 is full and closed, img1 takes no new batch
    const r = root()
    expect(() => assertNewName('sea.webp', { root: r })).toThrow(/img0 takes no new pictures/)
    expect(() => assertNewName('img1-sea.webp', { root: r })).toThrow(/img1 takes no new/)
    expect(() => assertNewName('sea.webp', { root: r, force: true })).toThrow(/img0/)
    expect(() => assertNewName('img2-sea.webp', { root: r })).not.toThrow()
    expect(() => assertNewName('img3-sea.webp', { root: r })).not.toThrow()
    // replacing a picture keeps its name and site
    writeFileSync(join(r, 'img', 'sea.webp'), WEBP_1x1)
    expect(() => assertNewName('sea.webp', { root: r, force: true })).not.toThrow()
  })
})

describe('withRecord', () => {
  it('replaces a record in its place and puts a new one before the first name after it', () => {
    const a = { 'b.webp': 1, 'z.webp': 2, 'c.webp': 3 }
    expect(Object.entries(withRecord(a, 'z.webp', 9))).toEqual([
      ['b.webp', 1],
      ['z.webp', 9],
      ['c.webp', 3],
    ])
    expect(Object.keys(withRecord(a, 'd.webp', 0))).toEqual([
      'b.webp',
      'd.webp',
      'z.webp',
      'c.webp',
    ])
    expect(Object.keys(withRecord(a, 'zz.webp', 0))).toEqual([
      'b.webp',
      'z.webp',
      'c.webp',
      'zz.webp',
    ])
  })
})

describe('assertNewSource', () => {
  it("refuses to overwrite another asset's code source without force", () => {
    const r = root()
    mkdirSync(join(r, 'src'))
    writeFileSync(join(r, 'src', 'x.svg'), '<svg/>')
    expect(() => assertNewSource('src/x.svg', { root: r })).toThrow(/exists/)
    expect(() => assertNewSource('src/x.svg', { root: r, force: true })).not.toThrow()
    expect(() => assertNewSource('src/y.html', { root: r })).not.toThrow()
  })
})

describe('generationCacheKey', () => {
  it('changes with provider, model, prompt or size so a cached image never gets a new prompt', () => {
    const base = {
      name: 'marsh',
      provider: 'openai',
      model: 'm1',
      prompt: 'dawn marsh',
      size: '1536x1024',
    }
    const k = generationCacheKey(base)
    expect(generationCacheKey({ ...base })).toBe(k)
    expect(k.startsWith('marsh-')).toBe(true)
    for (const over of [
      { provider: 'fal' },
      { model: 'm2' },
      { prompt: 'dusk marsh' },
      { size: '1024x1024' },
    ])
      expect(generationCacheKey({ ...base, ...over })).not.toBe(k)
  })
})
