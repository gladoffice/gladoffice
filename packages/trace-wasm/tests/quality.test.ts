// SPDX-License-Identifier: Apache-2.0
// Trace image quality on the five fixtures (docs/spec/svg-editor.md, Trace image › Quality
// targets). TRACE_REPORT=<folder> also writes each trace's SVG and figures there.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectKind } from '../src/detect'
import { countNodes, mae, ssim } from '../src/metrics'
import { tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import { presetSettings, type TraceSettings } from '../src/settings'
import { toSvg } from '../src/svg'
import type { Rgba, TraceResult } from '../src/types'
import { testCore } from './core'
import { fixture, FIXTURES, type Fixture } from './png'

const REPORT = process.env.TRACE_REPORT

async function traced(name: Fixture, change: Partial<TraceSettings> = {}) {
  const rgba = fixture(name)
  const settings = { ...presetSettings(detectKind(rgba)), ...change }
  const start = performance.now()
  const result = tracePicture(await testCore(), rgba, settings)
  const ms = Math.round(performance.now() - start)
  const drawn = rasterize(result, rgba.width, rgba.height)
  const figures = {
    kind: settings.preset,
    nodes: countNodes(result),
    shapes: result.shapes.length,
    colors: new Set(result.shapes.map((s) => s.color)).size,
    mae: Number(mae(drawn, rgba).toFixed(2)),
    ssim: Number(ssim(drawn, rgba).toFixed(4)),
    ms,
  }
  if (REPORT) {
    mkdirSync(REPORT, { recursive: true })
    const tag = Object.keys(change).length ? `${name}-${Object.values(change).join('-')}` : name
    writeFileSync(join(REPORT, `${tag}.svg`), toSvg(result))
    writeFileSync(join(REPORT, `${tag}.json`), JSON.stringify(figures))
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

describe('Trace image quality', () => {
  it('a flat logo traces to at most 450 nodes with a mean error under 2', async () => {
    const { figures } = await traced('logo')
    expect(figures.nodes).toBeLessThanOrEqual(450)
    expect(figures.mae).toBeLessThan(2)
  })

  it('a gradient icon keeps its bars as linear gradients', async () => {
    const { result } = await traced('icon', { gradients: true })
    const linear = result.shapes.filter((s) => s.gradient?.type === 'linear')
    expect(linear.length).toBeGreaterThanOrEqual(2)
  })

  it('a scan with uneven light traces to black shapes on a transparent background', async () => {
    const { result, rgba } = await traced('scan')
    expect(result.background).toBe(-1)
    expect(result.shapes.length).toBeGreaterThan(0)
    for (const shape of result.shapes) expect(result.palette[shape.color]).toEqual([0, 0, 0])
    // ink covers a few per cent of the page, evenly: no dark blotch where the light falls off
    const drawn = rasterize(result, rgba.width, rgba.height)
    let ink = 0
    for (let p = 0; p < drawn.data.length; p += 4) if (drawn.data[p]! < 128) ink++
    const share = ink / (rgba.width * rgba.height)
    expect(share).toBeGreaterThan(0.01)
    expect(share).toBeLessThan(0.3)
  })

  it('Cut out shapes share their edges and leave no gap', async () => {
    const { result, rgba } = await traced('cartoon', { layers: 'cutout' })
    expect(gapShare(result, rgba)).toBeLessThan(0.001)
  })

  it('stacked shapes leave no gap either', async () => {
    const { result, rgba } = await traced('cartoon', { layers: 'stacked' })
    expect(gapShare(result, rgba)).toBeLessThan(0.001)
  })

  it('Ignore background by colour clears the corner colour from the trace', async () => {
    const { result } = await traced('logo', { ignoreBackground: 'color' })
    const cream = [244, 239, 230]
    const near = result.palette.filter(
      (c, i) =>
        result.shapes.some((s) => s.color === i) &&
        Math.hypot(c[0] - cream[0]!, c[1] - cream[1]!, c[2] - cream[2]!) < 20,
    )
    expect(near).toEqual([])
    expect(result.background).toBe(-1)
  })

  // the budgets met on 2026-11-27 (the research's reference tracer: logo 219 nodes, MAE
  // 0.24; cartoon 6,111, 8.82; photo 7,386, 8.19)
  it.each([
    ['logo', 220, 0.55],
    ['cartoon', 9000, 9],
    ['photo', 6000, 8.2],
  ] as const)(
    'the %s traces to at most %i nodes with a mean error under %d',
    async (name, nodes, error) => {
      const { figures } = await traced(name)
      expect(figures.nodes).toBeLessThanOrEqual(nodes)
      expect(figures.mae).toBeLessThan(error)
    },
  )

  it.each(FIXTURES)('%s: traces within its budget', async (name) => {
    const { figures } = await traced(name)
    console.info(name, JSON.stringify(figures))
    expect(figures.nodes).toBeLessThan(presetSettings('photo').nodeWarning)
  })
})
