// SPDX-License-Identifier: MIT
// tools/images/import-slot-pictures.mjs (IMAGES.md §11b): Dot's generated pictures replace the
// stand-ins in their template frames, with manifest records and subject labels.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { importSlotPictures, slotName } from '../tools/images/import-slot-pictures.mjs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

const WEBP_1x1 = Buffer.from(
  'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
  'base64',
)
const TEMPLATE = 'poster-quiet-desk-t010'
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

/** a package with one template holding a stand-in, its manifest, labels and stand-in map */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'slot-'))
  tempDirs.push(root)
  const assets = join(root, 'templates', 'assets')
  const templatesDir = join(root, 'templates', 'templates')
  mkdirSync(join(assets, 'img'), { recursive: true })
  mkdirSync(templatesDir)
  writeFileSync(
    join(assets, 'manifest.json'),
    json({ version: 1, assets: { 'old.webp': { kind: 'photo' } } }),
  )
  const labelsPath = join(root, 'picture-subjects.json')
  writeFileSync(labelsPath, '{\n "old.webp": "home/still-life"\n}\n')
  const standInsPath = join(root, 'ai-stand-ins.json')
  writeFileSync(
    standInsPath,
    json({
      [TEMPLATE]: {
        '1/img-tray': { standIn: 'old.webp', slot: 't010-tray.png', batch: 'T1-B01' },
      },
    }),
  )
  const frame = {
    id: 'img-tray',
    type: 'image',
    width: 100,
    height: 100,
    src: 'asset:old.webp',
    naturalAspect: 1.5,
    cropX: 0.7,
    cropY: 0.2,
    cropScale: 1.6,
    radius: 12,
  }
  // the frame sits in a group, as in website sections; a one-line array keeps its layout
  const text = json({
    id: TEMPLATE,
    pages: [
      {
        elements: [
          { id: 'title', type: 'text' },
          { type: 'group', children: [frame] },
        ],
      },
    ],
  }).replace('"radius": 12', '"radius": 12,\n              "tint": [1, 2]')
  writeFileSync(join(templatesDir, `${TEMPLATE}.json`), text)
  const delivery = join(root, 'TP1-B01')
  mkdirSync(delivery)
  writeFileSync(join(delivery, 'tp1-001.webp'), WEBP_1x1)
  const side = {
    id: 'tp1-001',
    kind: 'photo',
    template: TEMPLATE,
    page: 1,
    element: 'img-tray',
    styles: ['prof-ecommerce'],
    description: 'A felt desk tray on a transparent ground, soft studio light.',
    tags: ['felt tray', 'desk', 'wool', 'studio', 'product photograph'],
    width: 1,
    height: 1,
    textSide: 'none',
    ground: 'transparent',
    model: 'image_gen; model not reported',
    prompt: 'Product photograph of a felt tray. No text.',
    license: 'CC0-1.0',
    sha256: createHash('sha256').update(WEBP_1x1).digest('hex'),
  }
  const writeSide = (extra = {}) =>
    writeFileSync(join(delivery, 'tp1-001.json'), json({ ...side, ...extra }))
  writeSide()
  const options = {
    folders: [delivery],
    pack: 'TP1',
    date: '2026-11-19',
    assetsRoot: assets,
    templatesDir,
    labelsPath,
    standInsPath,
  }
  return { assets, templatesDir, labelsPath, standInsPath, writeSide, options }
}

describe('importing slot pictures', () => {
  it('places slot pictures in their frames with records and labels', () => {
    const { assets, templatesDir, labelsPath, standInsPath, options } = setup()
    const name = 'img2-t010-tray.webp'
    expect(slotName(TEMPLATE, 'img-tray')).toBe(name)
    expect(importSlotPictures({ ...options, dryRun: true })).toMatchObject({
      problems: [],
      written: [],
    })
    expect(importSlotPictures(options)).toMatchObject({ problems: [], written: [name] })
    expect(readFileSync(join(assets, 'img', name))).toEqual(WEBP_1x1)
    expect(read(join(assets, 'manifest.json')).assets[name]).toEqual({
      kind: 'photo',
      method: 'native',
      generator: 'Dot: image_gen; model not reported',
      prompt: 'Product photograph of a felt tray. No text.',
      author: 'Dot',
      license: 'CC0-1.0',
      createdAt: '2026-11-19',
      width: 1,
      height: 1,
      bytes: WEBP_1x1.length,
      description: 'A felt desk tray on a transparent ground, soft studio light.',
      pack: 'TP1',
      tags: ['felt tray', 'desk', 'wool', 'studio', 'product photograph'],
    })
    // the label follows the stand-in it replaces
    expect(read(labelsPath)[name]).toBe('home/still-life')
    const element = read(join(templatesDir, `${TEMPLATE}.json`)).pages[0].elements[1].children[0]
    expect(element).toEqual({
      id: 'img-tray',
      type: 'image',
      width: 100,
      height: 100,
      src: `asset:${name}`,
      naturalAspect: 1,
      cropX: 0.5,
      cropY: 0.5,
      cropScale: 1,
      radius: 12,
      tint: [1, 2],
    })
    expect(readFileSync(join(templatesDir, `${TEMPLATE}.json`), 'utf8')).toContain('"tint": [1, 2]')
    expect(read(standInsPath)).toEqual({})
    // running it again changes nothing
    const before = readFileSync(join(templatesDir, `${TEMPLATE}.json`), 'utf8')
    expect(importSlotPictures(options).written).toEqual([])
    expect(readFileSync(join(templatesDir, `${TEMPLATE}.json`), 'utf8')).toBe(before)
  })

  it('takes a reviewer subject and leaves skipped pictures out', () => {
    const { labelsPath, options } = setup()
    const subjects = { 'tp1-001': 'business/desk-office' }
    expect(importSlotPictures({ ...options, skip: ['tp1-001'] })).toMatchObject({
      problems: [],
      written: [],
      skipped: ['tp1-001'],
    })
    importSlotPictures({ ...options, subjects })
    expect(read(labelsPath)['img2-t010-tray.webp']).toBe('business/desk-office')
  })

  it('refuses a slot picture whose sidecar or frame does not match', () => {
    const { assets, writeSide, options } = setup()
    writeSide({ sha256: '0'.repeat(64), element: 'img-nowhere', extra: 1 })
    expect(importSlotPictures(options)).toMatchObject({
      written: [],
      problems: [
        'tp1-001: sidecar has unknown extra',
        'tp1-001: SHA-256 differs from the sidecar',
        `tp1-001: no image element img-nowhere on page 1 of ${TEMPLATE}`,
      ],
    })
    writeSide({ width: 2 })
    expect(importSlotPictures(options).problems).toEqual([
      'tp1-001: pixel size differs from the sidecar',
    ])
    expect(Object.keys(read(join(assets, 'manifest.json')).assets)).toEqual(['old.webp'])
  })
})
