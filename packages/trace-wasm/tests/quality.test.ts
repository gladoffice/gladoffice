// SPDX-License-Identifier: Apache-2.0
// Trace image quality (docs/spec/svg-editor.md, Trace image › Quality targets): the icon,
// logo and scan drawn in code (scenes.ts) in every run; the real pictures only with
// TRACE_FIXTURES (README, Tests). TRACE_REPORT=<folder> also writes each trace's SVG and
// figures there.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countNodes, mae } from '../src/metrics'
import { autoSettings, tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import { presetSettings, type TraceSettings } from '../src/settings'
import { toSvg } from '../src/svg'
import type { Rgb, Rgba, TraceResult, TracedShape } from '../src/types'
import { testCore } from './core'
import { fixture, FIXTURES, REAL, scene } from './png'

const REPORT = process.env.TRACE_REPORT

async function traced(tag: string, rgba: Rgba, change: Partial<TraceSettings> = {}) {
  const settings = { ...autoSettings(rgba), ...change }
  const start = performance.now()
  const result = tracePicture(await testCore(), rgba, settings)
  const ms = Math.round(performance.now() - start)
  const drawn = rasterize(result, rgba.width, rgba.height)
  const figures = {
    kind: settings.preset,
    gradients: settings.gradients,
    nodes: countNodes(result),
    shapes: result.shapes.length,
    colors: new Set(result.shapes.map((s) => s.color)).size,
    mae: Number(mae(drawn, rgba).toFixed(2)),
    ms,
  }
  if (REPORT) {
    mkdirSync(REPORT, { recursive: true })
    const name = Object.keys(change).length ? `${tag}-${Object.values(change).join('-')}` : tag
    writeFileSync(join(REPORT, `${name}.svg`), toSvg(result))
    writeFileSync(join(REPORT, `${name}.json`), JSON.stringify(figures))
  }
  return { rgba, result, figures }
}

/** the share of pixels where the drawn trace shows the background colour through */
function gapShare(result: TraceResult, rgba: Rgba) {
  const drawn = rasterize(result, rgba.width, rgba.height, [255, 0, 255])
  let gaps = 0
  for (let p = 0; p < drawn.data.length; p += 4)
    if (drawn.data[p]! > 200 && drawn.data[p + 1]! < 60 && drawn.data[p + 2]! > 200) gaps++
  return gaps / (rgba.width * rgba.height)
}

/** The icon (owner review, 2026-11-27): five shapes on its page, each the right kind */
async function expectIcon(tag: string, rgba: Rgba) {
  const { result, figures } = await traced(tag, rgba)
  expect(figures.gradients).toBe(true)
  expect(result.shapes.length).toBeLessThanOrEqual(8)
  const rect = (min: number, max: number) =>
    result.shapes.filter(
      (s) =>
        s.shape?.type === 'rect' &&
        s.shape.r > 5 &&
        s.gradient &&
        Math.min(s.shape.width, s.shape.height) >= min &&
        Math.max(s.shape.width, s.shape.height) <= max,
    )
  // the background: one rounded rectangle 640 px wide with a gradient
  expect(rect(600, 700)).toHaveLength(1)
  // the bars: three rounded rectangles 90 px wide, their gradients running down
  const bars = rect(80, 260)
  expect(bars).toHaveLength(3)
  for (const bar of bars) {
    const g = bar.gradient!
    expect(g.type).toBe('linear')
    if (g.type === 'linear') expect(Math.abs(g.x2 - g.x1)).toBeLessThan(Math.abs(g.y2 - g.y1) * 0.2)
  }
  // the sphere: a circle of radius 120 with a radial gradient
  const spheres = result.shapes.filter(
    (s) =>
      s.shape?.type === 'ellipse' &&
      Math.abs(s.shape.rx - s.shape.ry) < 2 &&
      Math.abs(s.shape.rx - 120) < 4 &&
      s.gradient?.type === 'radial',
  )
  expect(spheres).toHaveLength(1)
  expect(figures.mae).toBeLessThanOrEqual(2.5)
}

/** The icon's straight sides (scenes.ts): the background's and the three bars' */
const SIDES = [
  [64, 64, 640, 640],
  [190, 470, 90, 150],
  [339, 430, 90, 190],
  [488, 380, 90, 240],
] as const

/** how far the traced rectangles' sides stray from the icon's true sides */
async function iconStraightness(tag: string, rgba: Rgba) {
  const { result } = await traced(tag, rgba)
  let worst = 0
  for (const [x, y, width, height] of SIDES) {
    const rect = result.shapes.find(
      (s) =>
        s.shape?.type === 'rect' &&
        Math.abs(s.shape.x - x) < 4 &&
        Math.abs(s.shape.y - y) < 4 &&
        Math.abs(s.shape.width - width) < 8,
    )?.shape
    expect(rect, `the rectangle at ${x}, ${y}`).toBeDefined()
    if (rect?.type !== 'rect') continue
    expect(rect.rotation).toBe(0)
    worst = Math.max(
      worst,
      Math.abs(rect.x - x),
      Math.abs(rect.y - y),
      Math.abs(rect.x + rect.width - x - width),
      Math.abs(rect.y + rect.height - y - height),
    )
  }
  return worst
}

/** The logo's star (scenes.ts) */
const STAR = [
  [400, 200],
  [440, 300],
  [548, 306],
  [464, 372],
  [492, 476],
  [400, 418],
  [308, 476],
  [336, 372],
  [252, 306],
  [360, 300],
] as const

/** The logo's star (scenes.ts): one polygon of ten straight sides, drawn above the disc */
async function expectStar(tag: string, rgba: Rgba) {
  const { result } = await traced(tag, rgba)
  const colour = (s: TracedShape, [r, g, b]: Rgb) => {
    const [cr, cg, cb] = result.palette[s.color]!
    return Math.abs(cr - r) + Math.abs(cg - g) + Math.abs(cb - b) < 40
  }
  const index = result.shapes.findIndex((s) => colour(s, [255, 200, 61]))
  expect(index).toBeGreaterThanOrEqual(0)
  const star = result.shapes[index]!
  expect(star.subpaths).toHaveLength(1)
  const commands = star.subpaths[0]!
  expect(commands.filter((c) => c.type === 'L')).toHaveLength(9)
  expect(commands.some((c) => c.type === 'C')).toBe(false)
  // above every piece of the orange disc
  const disc = result.shapes
    .map((s, i) => (colour(s, [232, 85, 45]) ? i : -1))
    .filter((i) => i >= 0)
  expect(disc.length).toBeGreaterThan(0)
  for (const i of disc) expect(i).toBeLessThan(index)
  // its corners within two pixels of the true ones (the tracer rounds a tip; the sides' lines meet near it)
  const corners = commands.flatMap((c) => ('x' in c ? [[c.x, c.y]] : []))
  for (const [x, y] of STAR) {
    const nearest = Math.min(...corners.map(([cx, cy]) => Math.hypot(cx! - x, cy! - y)))
    expect(nearest).toBeLessThanOrEqual(2)
  }
}

describe('Trace image quality, on pictures drawn in code', () => {
  it('a flat logo traces to at most 450 nodes with a mean error under 2', async () => {
    const { figures } = await traced('synthetic-logo', scene('logo'))
    expect(figures.nodes).toBeLessThanOrEqual(450)
    expect(figures.mae).toBeLessThan(2)
  })

  it("the logo's star is one polygon of ten straight sides, above the disc", async () => {
    await expectStar('synthetic-logo', scene('logo'))
  })

  it('Automatic turns Gradients on for an icon made of colour ramps', () => {
    expect(autoSettings(scene('icon')).gradients).toBe(true)
    expect(autoSettings(scene('logo')).gradients).toBe(false)
  })

  it('the icon traces to at most 8 shapes: one gradient rounded rectangle behind, gradient rounded-rectangle bars and a circle with a radial gradient', async () => {
    await expectIcon('synthetic-icon', scene('icon'))
  })

  it('a gradient icon keeps its bars as linear gradients', async () => {
    const { result } = await traced('synthetic-icon', scene('icon'), { gradients: true })
    const linear = result.shapes.filter((s) => s.gradient?.type === 'linear')
    expect(linear.length).toBeGreaterThanOrEqual(3)
  })

  it('a snapped straight side strays at most half a pixel from the true edge', async () => {
    expect(await iconStraightness('synthetic-icon', scene('icon'))).toBeLessThanOrEqual(0.5)
  })

  it('a scan with uneven light traces to black shapes on a transparent background', async () => {
    const { result, rgba } = await traced('synthetic-scan', scene('scan'))
    expect(result.background).toBe(-1)
    expect(result.shapes.length).toBeGreaterThan(0)
    for (const shape of result.shapes) expect(result.palette[shape.color]).toEqual([0, 0, 0])
    // ink covers a few per cent of the page, evenly: no dark blotch where the light falls off
    const drawn = rasterize(result, rgba.width, rgba.height)
    let ink = 0
    for (let p = 0; p < drawn.data.length; p += 4) if (drawn.data[p]! < 128) ink++
    const share = ink / (rgba.width * rgba.height)
    expect(share).toBeGreaterThan(0.02)
    expect(share).toBeLessThan(0.2)
  })

  it('Cut out shapes share their edges and leave no gap', async () => {
    const { result, rgba } = await traced('synthetic-icon', scene('icon'), { layers: 'cutout' })
    expect(gapShare(result, rgba)).toBeLessThan(0.001)
  })

  it('stacked shapes leave no gap either', async () => {
    const { result, rgba } = await traced('synthetic-logo', scene('logo'), { layers: 'stacked' })
    expect(gapShare(result, rgba)).toBeLessThan(0.001)
  })

  it('Ignore background by colour clears the corner colour from the trace', async () => {
    const { result } = await traced('synthetic-logo', scene('logo'), { ignoreBackground: 'color' })
    const cream = [244, 239, 230]
    const near = result.palette.filter(
      (c, i) =>
        result.shapes.some((s) => s.color === i) &&
        Math.hypot(c[0] - cream[0]!, c[1] - cream[1]!, c[2] - cream[2]!) < 20,
    )
    expect(near).toEqual([])
    expect(result.background).toBe(-1)
  })
})

// The real pictures, kept outside git: local runs only (the reference tracer of the
// research: logo 219 nodes, MAE 0.24; icon 904, 3.91; cartoon 6,111, 8.82; photo 7,386, 8.19)
describe.skipIf(!REAL)('Trace image quality, on the real pictures (TRACE_FIXTURES)', () => {
  it('the real icon traces to its five shapes like the drawn one', async () => {
    await expectIcon('icon', fixture('icon'))
  })

  it("the real logo's letters carry no sliver of another colour along their edges", async () => {
    const { result } = await traced('logo', fixture('logo'))
    // the text sits at y 630–710 in cream on navy; the teal arc ends above it
    const strays = result.shapes.filter((s) => {
      const [r, g, b] = result.palette[s.color]!
      const ys = s.subpaths.flat().flatMap((c) => ('y' in c ? [c.y] : []))
      const teal = g > r + 60 && b > r + 60
      return teal && Math.min(...ys) > 625
    })
    expect(strays).toEqual([])
  })

  it("the real logo's star is one polygon of ten straight sides, above the disc", async () => {
    await expectStar('logo', fixture('logo'))
  })

  it('the real icon keeps its straight sides within half a pixel', async () => {
    expect(await iconStraightness('icon', fixture('icon'))).toBeLessThanOrEqual(0.5)
  })

  it.each([
    ['logo', 220, 0.55],
    ['cartoon', 9000, 9],
    ['photo', 6000, 8.2],
  ] as const)(
    'the %s traces to at most %i nodes with a mean error under %d',
    async (name, nodes, error) => {
      const { figures } = await traced(name, fixture(name))
      expect(figures.nodes).toBeLessThanOrEqual(nodes)
      expect(figures.mae).toBeLessThan(error)
    },
  )

  it.each(FIXTURES)('%s: traces under the node warning', async (name) => {
    const { figures } = await traced(name, fixture(name))
    console.info(name, JSON.stringify(figures))
    expect(figures.nodes).toBeLessThan(presetSettings('photo').nodeWarning)
  })
})
