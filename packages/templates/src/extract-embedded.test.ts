// SPDX-License-Identifier: MIT
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import {
  EXTRACTED_GENERATOR,
  decodeDataUrl,
  defaultKind,
  embeddedPictures,
  extractedName,
  extractedRecord,
  templateShortId,
} from '../tools/images/extract-embedded-core.mjs'
import { checkAsset } from '../scripts/assets-core.mjs'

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

const big = `data:image/png;base64,${'iVBO'.repeat(2100)}`
const template = {
  id: 'presentation-blue-hour-g32536',
  author: 'GPT 6.1 Sol xhigh',
  created: '2026-10-29T02:48:20Z',
  pages: [
    {
      id: 'p1',
      backgroundImage: { src: big, mode: 'tile', texture: { kind: 'paper', seed: 1 } },
      elements: [
        { id: 'hero', type: 'image', src: big },
        { id: 'icon', type: 'image', src: 'data:image/svg+xml;utf8,%3Csvg%2F%3E' },
        { id: 'frame', type: 'image', src: '' },
        {
          id: 'g',
          type: 'group',
          children: [{ id: 'band', type: 'shape', fillImage: { src: big, mode: 'stretch' } }],
        },
      ],
    },
    { id: 'p2', backgroundImage: { src: big, mode: 'stretch' }, elements: [] },
  ],
}

describe('extracting embedded pictures (IMAGES.md, Embedded pictures)', () => {
  it('finds data URLs of 8 KB or more in images, backgrounds and fills, at any depth', () => {
    const found = embeddedPictures(template).map((u) => [u.page, u.field, u.element?.id])
    expect(found).toEqual([
      [0, 'background', undefined],
      [0, 'image', 'hero'],
      [0, 'fill', 'band'],
      [1, 'background', undefined],
    ])
  })

  it('decodes base64 and percent-encoded data URLs, and nothing else', () => {
    expect(decodeDataUrl('data:image/png;base64,AQID')).toEqual({
      mime: 'image/png',
      bytes: Buffer.from([1, 2, 3]),
    })
    const svg = decodeDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E')
    expect(svg?.mime).toBe('image/svg+xml')
    expect(svg?.bytes.toString()).toBe('<svg/>')
    expect(decodeDataUrl('data:text/plain,hi')).toBeNull()
    expect(decodeDataUrl('asset:x.webp')).toBeNull()
  })

  it('names a texture by its kind and hash, any other picture by its template and element', () => {
    const uses = embeddedPictures(template)
    const sha256 = 'abcdef0123456789'.repeat(4)
    const name = (use: (typeof uses)[number], taken = (_: string) => false) =>
      extractedName({ template, use, sha256, ext: 'webp', site: 1, taken })
    expect(templateShortId(template.id)).toBe('g32536')
    expect(templateShortId('website-nonna-pina-gelato-tl010')).toBe('tl010')
    expect(name(uses[0])).toBe('img1-texture-paper-abcdef0123.webp')
    expect(name(uses[1])).toBe('img1-g32536-hero.webp')
    expect(name(uses[2])).toBe('img1-g32536-band.webp')
    expect(name(uses[3])).toBe('img1-g32536-page-2-background.webp')
    // another picture holds the name: the hash tells them apart
    expect(name(uses[1], (n) => n === 'img1-g32536-hero.webp')).toBe(
      'img1-g32536-hero-abcdef01.webp',
    )
  })

  it('records where the picture came from, with no prompt, and the validator accepts it', () => {
    const uses = embeddedPictures(template)
    expect(defaultKind(uses[0])).toBe('texture')
    expect(defaultKind(uses[1])).toBe('illustration')
    const record = extractedRecord({ template, kind: 'photo' })
    expect(record).toEqual({
      kind: 'photo',
      method: 'extracted',
      extractedFrom: template.id,
      generator: EXTRACTED_GENERATOR,
      author: 'GPT 6.1 Sol xhigh',
      license: 'CC0-1.0',
      createdAt: '2026-10-29',
    })
    // a 1×1 PNG stands in for the file
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    )
    const path = join(tempDir('extracted-'), 'x.png')
    writeFileSync(path, png)
    const check = (meta: object) =>
      checkAsset('x.png', {
        root: dirname(path),
        manifest: { 'x.png': { ...meta, width: 1, height: 1, bytes: png.length } },
        files: new Map([['x.png', { bytes: png.length, path }]]),
      })
    expect(check(record)).toEqual([])
    expect(check({ ...record, extractedFrom: undefined }).join()).toMatch(/extractedFrom/)
  })
})
