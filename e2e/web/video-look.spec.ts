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

// the browser's picture is compared with the frame px for px; the WebKit project's is twice as wide
test.use({ deviceScaleFactor: 1 })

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

// docs/spec/editors/design-animation.md, Groups as one picture
test('the video export draws a group as the browser does: blur over inner clips, fades and blends as one', async ({
  page,
}) => {
  test.setTimeout(480_000)
  const still = (frame: object) =>
    kf([
      { offset: 0, ...frame },
      { offset: 1, ...frame },
    ])
  const part = (id: string, x: number, fill: string, frame: object, more: object = {}) =>
    createShape({ id, x, y: 0, width: 200, height: 160, fill, animation: still(frame), ...more })
  const group = (id: string, x: number, y: number, frame: object, children: CanvasElement[]) =>
    ({
      ...{ id, type: 'group', name: id, x, y, width: 300, height: 160, rotation: 0, opacity: 1 },
      ...{ locked: false, hidden: false, animation: still(frame), children },
    }) as unknown as CanvasElement
  const clip = { inset: [15, 15, 15, 15] }
  const doc = createDocument({ name: 'Groups', width: W, height: H })
  doc.kind = 'video'
  const scene = createPage('#e8e0c0')
  scene.advanceAfter = 1000
  scene.elements = [
    group('blur', 40, 40, { blur: 12 }, [part('a', 0, '#d02020', clip)]),
    group('edge', -120, 340, { blur: 20, scale: 1.2 }, [
      part('b', 0, '#d02020', clip),
      part('c', 100, '#2040d0', { x: 1 }),
    ]),
    group('fade', 360, 40, { opacity: 0.5 }, [
      part('d', 0, '#d02020', { x: 0 }),
      part('e', 100, '#2040d0', { x: 1 }),
    ]),
    group('nest', 360, 340, { blur: 6, opacity: 0.8 }, [
      group('in', 0, 0, { opacity: 0.6, inset: [0, 20, 0, 0] }, [
        part('f', 0, '#d02020', clip),
        part('g', 100, '#2040d0', { x: 1 }),
      ]),
    ]),
    group('mix', 680, 200, { x: 2 }, [
      part('h', 0, '#d0c020', { x: 0 }),
      part('i', 60, '#40d0d0', { x: 1 }, { blend: 'multiply' }),
    ]),
  ] as CanvasElement[]
  doc.pages = [scene]
  await page.setViewportSize({ width: W + 40, height: H + 40 })
  await page.goto(
    new URL('render.html', process.env.GLADOFFICE_RENDER_URL ?? 'http://127.0.0.1:4400/').href,
  )
  await page.waitForFunction(() => typeof window.__videoFrames === 'function')
  const area: [number, number, number, number] = [0, 0, W, H]
  const { frames, notes } = await page.evaluate(([d, o]) => window.__videoFrames(d, o), [
    doc,
    { width: W, height: H, times: [300] as number[], area, glyphs: true },
  ] as const)
  await page.evaluate(async (d) => {
    const w = window as unknown as {
      __playPage(doc: unknown, page: number): Promise<unknown>
      __seek(ms: number): void
    }
    await w.__playPage(d, 0)
    w.__seek(300)
  }, doc)
  const shot = (await page.locator('#artboard-page').screenshot()).toString('base64')
  // how many px differ visibly in each group's part of the page
  const off = await page.evaluate(
    async ([b64, got, w, h]) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${b64}`)).blob(),
      )
      const g = new OffscreenCanvas(w, h).getContext('2d')!
      g.drawImage(image, 0, 0)
      const want = g.getImageData(0, 0, w, h).data
      const parts = { blur: 0, edge: 0, fade: 0, nest: 0, mix: 0 }
      for (let i = 0; i < want.length; i++) {
        if (Math.abs(want[i]! - got[i]!) <= 12) continue
        const x = (i >> 2) % w
        const low = (i >> 2) / w > 280
        parts[x > 675 ? 'mix' : x > 330 ? (low ? 'nest' : 'fade') : low ? 'edge' : 'blur']++
      }
      return parts
    },
    [shot, frames[0]!, W, H] as const,
  )
  // WebKit has no canvas filters (Safari 26): WebGL2 draws them; without that the groups are
  // right, without their blur, and the export's notice says so
  const drawn = () =>
    'filter' in CanvasRenderingContext2D.prototype ||
    !!new OffscreenCanvas(1, 1).getContext('webgl2')
  if (await page.evaluate(drawn)) {
    expect(off).toEqual({ blur: 0, edge: 0, fade: 0, nest: 0, mix: 0 })
    expect(notes).toEqual([])
  } else {
    expect(off).toMatchObject({ fade: 0, mix: 0 })
    expect(notes).toEqual(['no-filters'])
  }
})
