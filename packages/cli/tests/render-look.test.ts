// SPDX-License-Identifier: Apache-2.0
// `render` draws an element's glow, also under a clip shape, and the additive blend
// (docs/spec/motion/masks-blend.md, 10.2; docs/spec/editors/design-styles.md, Shape and picture
// effects): a rotated beam's glow shows outside its box, at rest and when an inset keyframe
// has uncovered it; overlapping plus-lighter red and green add up to yellow.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { createDocument, createShape } from '@gladoffice/artboard/utils/factory'
import { keyframesParam } from '@gladoffice/artboard/animation/effects/keyframes'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/types'
import { findBrowser } from '../src/formats/diagrams'
import { serializeDesign } from '../src/formats/design'
import { run, tempDir } from './helpers'

/** a 600 × 300 dark video scene holding `elements` */
async function scene(elements: CanvasElement[]): Promise<string> {
  const doc: ArtboardDocument = { ...createDocument({ width: 600, height: 300 }), kind: 'video' }
  const page = doc.pages[0]!
  page.advanceAfter = 2000
  page.background = '#101018'
  page.elements = elements
  const file = join(tempDir(), 'look.glad')
  writeFileSync(file, await serializeDesign(doc))
  return file
}

/** the frame's pixel reader: at rest, or `time` ms in */
async function frame(file: string, time?: number) {
  const args = ['render', file, '--out', tempDir(), '--json']
  const r = await run(time === undefined ? args : [...args, '--time', String(time)])
  expect(r.code, r.stdout).toBe(0)
  const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
  return (x: number, y: number) => {
    const i = (Math.round(y) * png.width + Math.round(x)) * 4
    return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!]
  }
}

/**
 * a white 400 × 10 beam centred at (300, 150), turned 20°, with a red glow of 12; the point
 * 9 px off its long side (outside its box) and its centre
 */
const beam = (over: Partial<CanvasElement> = {}) =>
  createShape({
    id: 'beam',
    x: 100,
    y: 145,
    width: 400,
    height: 10,
    rotation: 20,
    fill: '#ffffff',
    glow: { color: '#ff3b3b', size: 12 },
    ...over,
  } as never)
const turn = (20 * Math.PI) / 180
const off = (d: number): [number, number] => [300 - Math.sin(turn) * d, 150 + Math.cos(turn) * d]
/** a glow pixel: clearly red over the dark ground */
const glowing = ([r, g, b]: number[]) => r! > 60 && r! > g! + 30 && r! > b! + 30

describe.skipIf(!findBrowser())('render draws glows and additive blends', () => {
  it("render draws a rotated rect's glow outside its box, at rest and under an inset clip", async () => {
    const still = await frame(await scene([beam()]))
    expect(still(300, 150)).toEqual([255, 255, 255])
    expect(glowing(still(...off(9)))).toBe(true)
    expect(glowing(still(...off(-9)))).toBe(true)
    // a reveal wipe: at its end inset 0 shows the whole glow (the clip counts the outset)
    const wipe = beam({
      animation: {
        effect: 'keyframes',
        duration: 500,
        delay: 0,
        trigger: 'auto',
        order: 0,
        easing: 'linear',
        params: {
          kf: keyframesParam([
            { offset: 0, inset: [0, 100, 0, 0] },
            { offset: 1, inset: [0, 0, 0, 0] },
          ]),
        },
      },
    })
    const file = await scene([wipe])
    const end = await frame(file, 1000)
    expect(glowing(end(...off(9)))).toBe(true)
    expect(glowing(end(...off(-9)))).toBe(true)
    // half-way the right half is still hidden, glow and all
    const mid = await frame(file, 250)
    const right = (d: number): [number, number] => {
      const [x, y] = off(d)
      return [x + Math.cos(turn) * 120, y + Math.sin(turn) * 120]
    }
    expect(glowing(mid(...right(9)))).toBe(false)
    expect(mid(...right(0))[1]).toBeLessThan(60)
    // a still clipShape inset 0 keeps the glow too
    const clipped = await frame(await scene([beam({ clipShape: { inset: [0, 0, 0, 0] } })]))
    expect(glowing(clipped(...off(9)))).toBe(true)
  }, 240_000)

  it('render adds overlapping plus-lighter red and green to yellow', async () => {
    const box = (id: string, x: number, fill: string) =>
      createShape({ id, x, y: 100, width: 200, height: 100, fill, blend: 'plus-lighter' })
    const file = await scene([box('red', 100, '#ff0000'), box('green', 200, '#00ff00')])
    for (const at of [undefined, 1000]) {
      const px = await frame(file, at)
      const [r, g, b] = px(250, 150)
      // red + green, over the dark ground: yellow
      expect(r).toBeGreaterThan(240)
      expect(g).toBeGreaterThan(240)
      expect(b).toBeLessThan(60)
      expect(px(150, 150)[1]).toBeLessThan(60)
    }
  }, 240_000)
})
