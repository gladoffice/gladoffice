// SPDX-License-Identifier: Apache-2.0
// The video export's compositor draws a glow under a clip shape and the additive blend
// (docs/spec/motion/masks-blend.md, 10.2 and 10.5): a beam wiped in by an inset keyframe
// shows its whole glow at the end, and overlapping plus-lighter red and green add up to
// yellow, the green one moving. Runs against the artboard render harness
// (packages/artboard/dev/render.html at GLADOFFICE_RENDER_URL, docs/testing/e2e.md).
import { expect, test } from '@playwright/test'
import type { CanvasElement, ElementAnimation } from '../../packages/artboard/src/types'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import './video-frames-helpers'

const W = 960
const H = 540

const kf = (frames: object[]): ElementAnimation =>
  ({
    effect: 'keyframes',
    duration: 500,
    delay: 0,
    trigger: 'auto',
    order: 0,
    easing: 'linear',
    params: { kf: JSON.stringify(frames) },
  }) as ElementAnimation

test('the video export draws a glow under an inset clip and adds plus-lighter red and green to yellow', async ({
  page,
}) => {
  // the harness is a dev server: its first page compiles the export's modules
  test.setTimeout(480_000)
  const doc = createDocument({ name: 'Look', width: W, height: H })
  doc.kind = 'video'
  const scene = createPage('#101018')
  scene.advanceAfter = 2000
  scene.elements = [
    // a white beam, 400 × 10 at (100, 145), with a red glow of 12, wiped in from the left
    createShape({
      id: 'beam',
      x: 100,
      y: 145,
      width: 400,
      height: 10,
      fill: '#ffffff',
      glow: { color: '#ff3b3b', size: 12 },
      animation: kf([
        { offset: 0, inset: [0, 100, 0, 0] },
        { offset: 1, inset: [0, 0, 0, 0] },
      ]),
    }),
    createShape({
      id: 'red',
      x: 100,
      y: 300,
      width: 200,
      height: 100,
      fill: '#ff0000',
      blend: 'plus-lighter',
    }),
    createShape({
      id: 'green',
      x: 150,
      y: 300,
      width: 200,
      height: 100,
      fill: '#00ff00',
      blend: 'plus-lighter',
      animation: kf([
        { offset: 0, x: 0 },
        { offset: 1, x: 50 },
      ]),
    }),
  ] as CanvasElement[]
  doc.pages = [scene]
  await page.goto(
    new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4400/').href,
  )
  await page.waitForFunction(() => typeof window.__videoFrames === 'function')
  const opts = {
    width: W,
    height: H,
    times: [1000],
    area: [0, 0, W, H] as [number, number, number, number],
    glyphs: true,
  }
  const { frames } = await page.evaluate(([d, o]) => window.__videoFrames(d, o), [
    doc,
    opts,
  ] as const)
  const px = (x: number, y: number) => frames[0]!.slice((y * W + x) * 4, (y * W + x) * 4 + 3)
  const glowing = ([r, g, b]: number[]) => r! > 60 && r! > g! + 30 && r! > b! + 30
  // the beam itself, and its glow 9 px above and below its box at the end of the wipe
  expect(px(300, 150)).toEqual([255, 255, 255])
  expect(glowing(px(300, 141)), String(px(300, 141))).toBe(true)
  expect(glowing(px(300, 159)), String(px(300, 159))).toBe(true)
  // and past its ends (inset 0 counts the glow's outset)
  expect(glowing(px(95, 150)), String(px(95, 150))).toBe(true)
  // the overlap of red (100–300) and green (moved to 200–400): yellow; red alone stays red
  const [r, g, b] = px(250, 350)
  expect(r, String([r, g, b])).toBeGreaterThan(240)
  expect(g).toBeGreaterThan(240)
  expect(b).toBeLessThan(60)
  expect(px(150, 350)[1]).toBeLessThan(60)
  expect(px(350, 350)[0]).toBeLessThan(60)
})
