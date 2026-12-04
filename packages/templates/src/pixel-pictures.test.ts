// SPDX-License-Identifier: Apache-2.0
// tools/images/import-pixel-pictures.mjs (IMAGES.md §11c): the SVG library's pixel assets
// become PNG and APNG pictures of the picture library, with records and subject labels.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { checkAsset, loadAssets } from '../scripts/assets-core.mjs'
import { importPixelPictures, pixelSubject } from '../tools/images/import-pixel-pictures.mjs'
import { rasterPx } from '../../../tools/svg-assets/pixel/raster.mjs'
import { loadPalettes } from '../../../tools/svg-assets/pixel/px.mjs'

const REPO = join(__dirname, '..', '..', '..')
const SOURCES = join(REPO, 'apps', 'svg', 'pixel-sources')
const SUBJECTS = join(REPO, 'packages', 'stylepick', 'data', 'subjects.json')
const LIBRARY = JSON.parse(
  readFileSync(join(REPO, 'apps', 'svg', 'library', 'index.json'), 'utf8'),
) as { assets: { id: string; name: string; tags: string[]; category: string }[] }

const STILL = 'buildings-pf-backdrop-sea-horizon-layer-pixel'
const ANIMATED = 'animals-pf-boss-stone-guardian-pixel'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a package with an empty manifest and labels, a sources folder and an SVG library index */
function setup(ids = [STILL, ANIMATED], recordIds = ids) {
  const root = mkdtempSync(join(tmpdir(), 'pixel-pictures-'))
  tempDirs.push(root)
  const assetsRoot = join(root, 'templates', 'assets')
  mkdirSync(join(assetsRoot, 'img'), { recursive: true })
  writeFileSync(join(assetsRoot, 'manifest.json'), JSON.stringify({ version: 1, assets: {} }))
  const labelsPath = join(root, 'picture-subjects.json')
  writeFileSync(labelsPath, '{\n "a.webp": "food/drinks"\n}\n')
  const sourcesDir = join(root, 'apps', 'svg', 'pixel-sources')
  mkdirSync(sourcesDir, { recursive: true })
  for (const id of ids) copyFileSync(join(SOURCES, `${id}.px`), join(sourcesDir, `${id}.px`))
  const svgIndexPath = join(root, 'apps', 'svg', 'library', 'index.json')
  mkdirSync(join(root, 'apps', 'svg', 'library'), { recursive: true })
  writeFileSync(
    svgIndexPath,
    JSON.stringify({ assets: LIBRARY.assets.filter((a) => recordIds.includes(a.id)) }),
  )
  const options = {
    date: '2026-12-04',
    assetsRoot,
    labelsPath,
    subjectsPath: SUBJECTS,
    sourcesDir,
    svgIndexPath,
  }
  return { assetsRoot, labelsPath, options }
}

const manifestOf = (assetsRoot: string) =>
  JSON.parse(readFileSync(join(assetsRoot, 'manifest.json'), 'utf8')).assets as Record<
    string,
    Record<string, unknown>
  >

describe('importing pixel pictures', () => {
  it('imports pixel assets as PNG and APNG pictures with their records and labels', () => {
    const { assetsRoot, labelsPath, options } = setup()
    const result = importPixelPictures(options)
    expect(result.problems).toEqual([])
    const still = `img2-pixel-${STILL}.png`
    const animated = `img2-pixel-${ANIMATED}.png`
    expect(result.written).toEqual([animated, still])
    expect(result).toMatchObject({ stills: 1, animated: 1 })
    const palettes = loadPalettes()
    for (const [name, id] of [
      [still, STILL],
      [animated, ANIMATED],
    ] as const) {
      const bytes = readFileSync(join(assetsRoot, 'img', name))
      expect(
        bytes.equals(rasterPx(readFileSync(join(SOURCES, `${id}.px`), 'utf8'), palettes).png!),
      ).toBe(true)
    }
    // the animated one is an APNG (acTL before the first IDAT)
    const apng = readFileSync(join(assetsRoot, 'img', animated))
    expect(apng.indexOf('acTL')).toBeGreaterThan(0)
    expect(apng.indexOf('acTL')).toBeLessThan(apng.indexOf('IDAT'))
    const svg = LIBRARY.assets.find((a) => a.id === ANIMATED)!
    const manifest = manifestOf(assetsRoot)
    expect(manifest[animated]).toEqual({
      kind: 'illustration',
      method: 'code',
      source: `../../apps/svg/pixel-sources/${ANIMATED}.px`,
      generator: 'tools/svg-assets/pixel/raster.mjs',
      author: 'GPT-6.2 Astra xhigh',
      license: 'CC0-1.0',
      createdAt: '2026-12-04',
      width: 48,
      height: 48,
      bytes: apng.length,
      description: svg.name,
      medium: 'pixel-art',
      origin: 'pixel',
      pixelated: true,
      tags: svg.tags,
    })
    // the validator takes them
    const assets = loadAssets(assetsRoot)
    expect(checkAsset(animated, assets)).toEqual([])
    expect(checkAsset(still, assets)).toEqual([])
    const labels = JSON.parse(readFileSync(labelsPath, 'utf8'))
    expect(labels).toEqual({
      'a.webp': 'food/drinks',
      [animated]: 'animals/wildlife',
      [still]: 'nature/sea-coast',
    })
  })

  it('a second import changes nothing', () => {
    const { assetsRoot, labelsPath, options } = setup()
    importPixelPictures(options)
    const before = [
      readFileSync(join(assetsRoot, 'manifest.json'), 'utf8'),
      readFileSync(labelsPath, 'utf8'),
    ]
    // another day keeps the day it was first imported; a label set by hand stays
    const labels = JSON.parse(before[1]!)
    labels[`img2-pixel-${STILL}.png`] = 'travel/holidays'
    writeFileSync(labelsPath, `${JSON.stringify(labels, null, 1)}\n`)
    const again = importPixelPictures({ ...options, date: '2026-12-05' })
    expect(again.problems).toEqual([])
    expect(again.written).toEqual([])
    expect(readFileSync(join(assetsRoot, 'manifest.json'), 'utf8')).toBe(before[0])
    expect(JSON.parse(readFileSync(labelsPath, 'utf8'))[`img2-pixel-${STILL}.png`]).toBe(
      'travel/holidays',
    )
  })

  it('refuses a .px without a library record', () => {
    const { assetsRoot, options } = setup([STILL, ANIMATED], [STILL])
    const result = importPixelPictures(options)
    expect(result.problems.join()).toMatch(new RegExp(`${ANIMATED}: no record in the SVG library`))
    expect(result.written).toEqual([])
    expect(manifestOf(assetsRoot)).toEqual({})
  })

  it("a label comes from the name when the category allows its group, else the category's subject", () => {
    const subjects = JSON.parse(readFileSync(SUBJECTS, 'utf8'))
    // the SVG library's own records: their English names and tags
    const label = (id: string) =>
      pixelSubject(
        LIBRARY.assets.find((a) => a.id === id)!,
        subjects,
      )
    expect(label('animals-pf-crow-pixel')).toBe('animals/birds')
    // a lantern moth is no festival: that group is not the category's
    expect(label('animals-pf-lantern-moth-pixel')).toBe('animals/wildlife')
    expect(label('vehicles-td-bicycle-pixel')).toBe('city/transport')
    expect(label('vehicles-pf-hot-air-balloon-pixel')).toBe('city/transport')
    expect(label('symbols-ui-heart-full-pixel')).toBe('sport/games-toys')
    expect(label('tiles-td-shore-fill-pixel')).toBe('nature/sea-coast')
    expect(label('tiles-pf-block-crate-pixel')).toBe('abstract/texture-pattern')
    expect(label('objects-pf-barrel-pixel')).toBe('sport/games-toys')
    expect(label('people-pf-baker-pixel')).toBe('people/work')
    expect(label('people-pf-knight-teal-pixel')).toBe('people/portrait')
  })
})
