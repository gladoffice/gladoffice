// SPDX-License-Identifier: MIT
// tools/images/import-typical-pictures.mjs (IMAGES.md §11a): Dot's reviewed typical pictures
// become library pictures with their manifest records and subject labels.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { importTypicalPictures, typicalName } from '../tools/images/import-typical-pictures.mjs'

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

/** a package with an empty manifest, a labels file and a two-subject list; a delivery folder */
function setup() {
  const root = tempDir('typical-')
  const assets = join(root, 'templates', 'assets')
  mkdirSync(join(assets, 'img'), { recursive: true })
  mkdirSync(join(root, 'stylepick'))
  writeFileSync(join(assets, 'manifest.json'), JSON.stringify({ version: 1, assets: {} }))
  const labelsPath = join(root, 'stylepick', 'picture-subjects.json')
  writeFileSync(labelsPath, '{\n "a.webp": "food/tea"\n}\n')
  const subjectsPath = join(root, 'stylepick', 'subjects.json')
  writeFileSync(
    subjectsPath,
    JSON.stringify({
      groups: [
        { id: 'people', subjects: [{ id: 'people/work' }] },
        { id: 'business', subjects: [{ id: 'business/desk-office' }] },
      ],
    }),
  )
  const delivery = join(root, 'PX1-B01')
  mkdirSync(delivery)
  writeFileSync(join(delivery, 'people-work-001.webp'), WEBP_1x1)
  const side = {
    id: 'people-work-001',
    kind: 'photo',
    category: 'people-work',
    subjects: ['people/work', 'business/desk-office'],
    description: 'Four colleagues talk around a table in a bright office.',
    tags: ['office', 'team meeting', 'colleagues', 'laptops', 'copy space'],
    orientation: 'square',
    width: 1,
    height: 1,
    textSide: 'right',
    model: 'image_gen; model not reported',
    prompt: 'Photorealistic natural photograph, a small team meeting. No text.',
    license: 'CC0-1.0',
    sha256: createHash('sha256').update(WEBP_1x1).digest('hex'),
  }
  const writeSide = (extra = {}) =>
    writeFileSync(
      join(delivery, 'people-work-001.json'),
      `${JSON.stringify({ ...side, ...extra }, null, 2)}\n`,
    )
  writeSide()
  const options = { folders: [delivery], pack: 'PX1', date: '2026-11-18' }
  const paths = { assetsRoot: assets, labelsPath, subjectsPath }
  return { assets, labelsPath, writeSide, options, paths }
}

describe('importing typical pictures', () => {
  it('imports typical pictures with their records and labels', () => {
    const { assets, labelsPath, options, paths } = setup()
    // a new typical picture goes on the open picture site, img2
    const name = 'img2-typical-people-work-001.webp'
    expect(importTypicalPictures({ ...options, ...paths, dryRun: true }).written).toEqual([])
    const result = importTypicalPictures({ ...options, ...paths })
    expect(result).toMatchObject({ problems: [], written: [name] })
    expect(readFileSync(join(assets, 'img', name))).toEqual(WEBP_1x1)
    const record = JSON.parse(readFileSync(join(assets, 'manifest.json'), 'utf8')).assets[name]
    expect(record).toEqual({
      kind: 'photo',
      method: 'native',
      generator: 'Dot: image_gen; model not reported',
      prompt: 'Photorealistic natural photograph, a small team meeting. No text.',
      author: 'Dot',
      license: 'CC0-1.0',
      createdAt: '2026-11-18',
      width: 1,
      height: 1,
      bytes: WEBP_1x1.length,
      description: 'Four colleagues talk around a table in a bright office.',
      origin: 'typical',
      pack: 'PX1',
      subjects: ['people/work', 'business/desk-office'],
      tags: ['office', 'team meeting', 'colleagues', 'laptops', 'copy space'],
    })
    expect(JSON.parse(readFileSync(labelsPath, 'utf8'))).toEqual({
      'a.webp': 'food/tea',
      [name]: 'people/work',
    })
    // running it again changes nothing
    const manifest = readFileSync(join(assets, 'manifest.json'), 'utf8')
    expect(importTypicalPictures({ ...options, ...paths }).written).toEqual([])
    expect(readFileSync(join(assets, 'manifest.json'), 'utf8')).toBe(manifest)
  })

  it('a typical picture imported before keeps its img1 name', () => {
    const { assets, options, paths } = setup()
    const old = 'img1-typical-people-work-001.webp'
    const manifestPath = join(assets, 'manifest.json')
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ version: 1, assets: { [old]: { origin: 'typical', pack: 'PX0' } } }, null, 2)}\n`,
    )
    expect(typicalName('people-work-001', {})).toBe('img2-typical-people-work-001.webp')
    expect(importTypicalPictures({ ...options, ...paths }).written).toEqual([old])
    expect(Object.keys(JSON.parse(readFileSync(manifestPath, 'utf8')).assets)).toEqual([old])
  })

  it('refuses a typical picture whose sidecar does not match its file', () => {
    const { assets, writeSide, options, paths } = setup()
    writeSide({ sha256: '0'.repeat(64), width: 2, subjects: ['people/nowhere'], extra: 1 })
    const { problems, written } = importTypicalPictures({ ...options, ...paths })
    expect(written).toEqual([])
    expect(problems).toEqual([
      'people-work-001: sidecar has unknown extra',
      'people-work-001: unknown subject people/nowhere',
      'people-work-001: SHA-256 differs from the sidecar',
      'people-work-001: pixel size differs from the sidecar',
    ])
    expect(JSON.parse(readFileSync(join(assets, 'manifest.json'), 'utf8')).assets).toEqual({})
  })
})
