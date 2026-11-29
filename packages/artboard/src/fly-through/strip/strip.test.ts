// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { flyThroughTrack } from '../track'
import { assetMeta } from './assets'
import { chooseHero, chooseTheme } from './choose'
import { kind, stripStill } from './index'
import { groundMarkup, StripIds } from './render'
import { hasLibrary, readLibraryAsset, STOPS, FRAME, themedFlyThrough } from './testing'
import { ofStyle, STRIP_THEMES, stripTheme, themeAssetIds } from './themes'
import { layerShift, PARALLAX, stripScene, stripShot } from './world'

it('the pool theme offers only swimmers', () => {
  const theme = stripTheme('pool')
  expect(theme.heroes).toEqual(['people-swimmer-crawl-rounded-cartoon'])
  expect(theme.hero).toBe(theme.heroes[0])
})

it("a swimming theme's hero passes blocks, hazards and gaps without a jump", () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
  const items = [
    { id: 'float', stop: 's1', dx: 700, role: 'block' as const, asset: 'float' },
    { id: 'duck', stop: 's2', dx: 700, role: 'hazard' as const, asset: 'duck' },
    { id: 'deep', stop: 's3', dx: 700, w: 200, role: 'gap' as const },
  ]
  const scene = (theme: string) => {
    const flyThrough = { kind: 'strip' as const, theme, items, assets: { float: svg, duck: svg } }
    return stripScene(flyThrough, flyThroughTrack(flyThrough, STOPS, FRAME))
  }
  expect(stripTheme('pool').swim).toBe(true)
  expect(stripTheme('surf-sea').swim).toBeUndefined()
  const pool = scene('pool')
  expect(pool.obstacles.filter((o) => o.role !== 'coin')).toHaveLength(3)
  expect(pool.arcs).toEqual([])
  expect(scene('surf-sea').arcs.length).toBeGreaterThan(0)
})

it('a theme without a foreground band has no foreground key', () => {
  for (const theme of STRIP_THEMES) {
    if (theme.id === 'pool' || theme.id === 'surf-sea') {
      expect(theme.foreground).toBeDefined()
      expect(themeAssetIds(theme)).toContain(theme.foreground!.asset)
    } else expect(theme).not.toHaveProperty('foreground')
  }
})

describe.skipIf(!hasLibrary)('the platformer fly-through', () => {
  it("every theme's hero and world assets share one style", async () => {
    for (const theme of STRIP_THEMES) {
      for (const id of [...themeAssetIds(theme), ...theme.heroes]) {
        expect(ofStyle(id, theme.style), `${theme.id}: ${id}`).toBe(true)
        const svg = await readLibraryAsset(id)
        expect(svg, `${theme.id}: ${id} is in the library`).toBeDefined()
        expect(assetMeta(svg!).style, `${theme.id}: ${id}`).toBe(theme.style)
      }
      expect(theme.heroes).toContain(theme.hero)
    }
  })

  it("the hero picker offers only the theme's style", async () => {
    for (const theme of STRIP_THEMES)
      for (const id of theme.heroes) {
        const meta = assetMeta((await readLibraryAsset(id))!)
        expect(meta.style).toBe(theme.style)
        if (theme.style === 'pixel')
          expect(Object.keys(meta.pixel?.frames?.clips ?? {})).toEqual(
            expect.arrayContaining(['walk', 'jump', 'idle']),
          )
        else {
          expect(meta.rig).toBe('humanoid-v1')
          expect(meta.view).toBe('side')
        }
      }
    // a hero of another style is refused
    const { flyThrough } = await themedFlyThrough('meadow')
    const refused = await chooseHero(flyThrough, 'people-backpacker-flat-cut', readLibraryAsset)
    expect(refused.hero!.asset).toBe(stripTheme('meadow').hero)
    const picked = await chooseHero(flyThrough, 'people-pf-knight-teal-pixel', readLibraryAsset)
    expect(picked.hero!.asset).toBe('people-pf-knight-teal-pixel')
    expect(picked.assets!['people-pf-knight-teal-pixel']).toBeDefined()
    expect(picked.assets![stripTheme('meadow').hero]).toBeUndefined()
  })

  it('choosing a theme copies the SVGs it draws into the fly-through', async () => {
    const park = await chooseTheme(undefined, 'park', readLibraryAsset)
    const theme = stripTheme('park')
    expect(Object.keys(park.assets!).sort()).toEqual([...themeAssetIds(theme), theme.hero].sort())
    for (const svg of Object.values(park.assets!)) expect(svg).toMatch(/^<svg/)
    // a humanoid hero's frames are sampled when it is chosen
    expect(Object.keys(park.hero!.frames!)).toEqual(
      expect.arrayContaining([
        'walk-0',
        'walk-7',
        'jump-crouch',
        'jump-up',
        'jump-down',
        'land',
        'idle',
      ]),
    )
    expect(park.hero!.frames!['walk-0']!['thigh-l']).toHaveLength(6)
    // another theme: its own pieces and hero, nothing left of the first
    const cave = await chooseTheme(
      {
        ...park,
        items: [{ id: 'i', stop: 's1', dx: 0, role: 'block', asset: 'objects-toolbox-flat-cut' }],
      },
      'cave',
      readLibraryAsset,
    )
    expect(Object.keys(cave.assets!).every((id) => id.endsWith('-pixel'))).toBe(true)
    expect(cave.hero!.asset).toBe(stripTheme('cave').hero)
    expect(cave.items![0]!.asset).toBeUndefined()
    expect(cave.scale).toBe(6)
  })

  it('parallax layers move at their factors of the camera', async () => {
    const { flyThrough, track } = await themedFlyThrough('park')
    const scene = stripScene(flyThrough, track)
    for (const t of [0, 0.5, 1, 1.75]) {
      const { camX } = stripShot(scene, t, 0)
      expect(layerShift('sky', camX)).toBeCloseTo(0)
      for (const layer of ['far', 'mid', 'near', 'front'] as const)
        expect(layerShift(layer, camX)).toBeCloseTo(-camX * PARALLAX[layer])
      // the light mode's far layer stands still
      expect(layerShift('far', camX, true)).toBe(0)
      const svg = stripStill(flyThrough, track, t, FRAME)
      const shifts = [...svg.matchAll(/<g transform="translate\(([-\d.]+) 0\)">/g)].map((m) =>
        Number(m[1]),
      )
      expect(shifts).toEqual(
        (['far', 'mid', 'near', 'front'] as const).map(
          (l) => Math.round(-camX * PARALLAX[l] * 100) / 100 || 0,
        ),
      )
    }
    expect(PARALLAX).toEqual({ sky: 0, far: 0.15, mid: 0.45, near: 1, front: 1.25 })
  })

  it("a strip's still is SVG made without a canvas", async () => {
    // this file runs in Node: no document, no canvas
    expect(typeof document).toBe('undefined')
    for (const theme of STRIP_THEMES) {
      const { flyThrough, track } = await themedFlyThrough(theme.id)
      const url = await kind.still(flyThrough, track, 0.5, { width: 960, height: 540 })
      expect(url).toMatch(/^data:image\/svg\+xml/)
      const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
      expect(svg).toMatch(
        /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 1920 1080" width="960" height="540"/,
      )
      // every asset drawn as an image, never inlined; the hero mid-way, pixel art pixelated
      expect(svg).not.toMatch(/<g[^>]*data-gladoffice-bone/)
      expect(svg).toMatch(/<image data-hero=""/)
      if (theme.style === 'pixel') expect(svg).toContain('image-rendering:pixelated')
    }
    // the same fly-through, t and size: the same picture
    const { flyThrough, track } = await themedFlyThrough('meadow')
    expect(await kind.still(flyThrough, track, 1, FRAME)).toBe(
      await kind.still(flyThrough, track, 1, FRAME),
    )
  })

  it("a strip's still in a move walks the hero; at rest it stands", async () => {
    for (const id of ['meadow', 'park']) {
      const { flyThrough, track } = await themedFlyThrough(id)
      const scene = stripScene(flyThrough, track)
      // before the first block's arc: the hero on the ground
      const t = 0.1
      expect(stripShot(scene, t, 1).hero!.url, id).not.toBe(stripShot(scene, t, 0).hero!.url)
      const standing = await kind.still(flyThrough, track, t, FRAME)
      const walking = await kind.still(flyThrough, track, t, FRAME, 1)
      expect(walking, id).not.toBe(standing)
      expect(decodeURIComponent(walking), id).toContain(
        stripStill(flyThrough, track, t, FRAME, false, 1),
      )
      // going back: the hero faces the other way
      const back = decodeURIComponent(await kind.still(flyThrough, track, t, FRAME, -1))
      expect(back, id).toMatch(/<image data-hero=""[^>]*scale\(-1/)
    }
  })

  it('the planes fix each slide to its stop in the world', () => {
    const track = flyThroughTrack({ kind: 'strip', theme: 'meadow' }, STOPS, FRAME)
    expect(kind.planes(track, 0)).toEqual([
      { index: 0, transform: 'translateX(0px)', opacity: 1, z: 1 },
    ])
    expect(kind.planes(track, 0.25)).toEqual([
      { index: 0, transform: 'translateX(-480px)', opacity: 1, z: 1 },
      { index: 1, transform: 'translateX(1440px)', opacity: 1, z: 2 },
    ])
  })
})

it('a band ground draws its marks along each ground segment and none over a gap', () => {
  const flyThrough = {
    kind: 'strip' as const,
    theme: 'street',
    items: [
      { id: 'pit', stop: 's1', dx: 700, w: 200, role: 'gap' as const },
      { id: 'step', stop: 's2', dx: 300, w: 250, h: 130, role: 'step' as const },
    ],
  }
  const scene = stripScene(flyThrough, flyThroughTrack(flyThrough, STOPS, FRAME))
  const html = groundMarkup(scene, new StripIds('test'))
  const lines = [...html.matchAll(/<line [^>]+>/g)].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  )
  const dashed = lines.filter((l) => l['stroke-dasharray'])
  expect(scene.obstacles.some((o) => o.role === 'gap')).toBe(true)
  expect(scene.ground.some((r) => r.height > 0)).toBe(true)
  expect(dashed).toHaveLength(scene.ground.length)
  expect(lines.length).toBe(dashed.length * 2)
  for (const [i, run] of scene.ground.entries()) {
    const line = dashed[i]!
    const y = scene.groundY - run.height + 0.06 * scene.H
    expect(Number(line.x1)).toBeCloseTo(run.a, 2)
    expect(Number(line.x2)).toBeCloseTo(run.b, 2)
    expect(Number(line.y1)).toBeCloseTo(y, 2)
    expect(Number(line.y2)).toBeCloseTo(y, 2)
    expect(Number(line['stroke-width'])).toBeCloseTo(0.006 * scene.H, 2)
    expect(line['stroke-dasharray']!.split(/[ ,]+/).map(Number)).toEqual([
      0.05 * scene.H,
      0.04 * scene.H,
    ])
  }
})
