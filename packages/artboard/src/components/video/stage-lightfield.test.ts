// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The light fields on the preview stage (docs/spec/video.md, 14, Preview), with a fake drawing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPage } from '../../utils/factory'
import type { CanvasElement, LightField, LightFieldElement, Page } from '../../types'
import { stageLightFields } from './stage-lightfield'

const FIELD: LightField = { layers: [{ kind: 'strands' }] }

const lightField = (id: string, over: Partial<LightFieldElement> = {}): LightFieldElement => ({
  id,
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 400,
  height: 200,
  rotation: 0,
  opacity: 1,
  field: FIELD,
  ...over,
})

/** a fake drawing: records each call's moment and size */
function fakeDraw() {
  const calls: { ms: number; width: number; height: number; field: LightField }[] = []
  let loads = 0
  const load = async () => {
    loads++
    return (_ctx: unknown, field: LightField, ms: number, width: number, height: number) => {
      calls.push({ ms, width, height, field })
    }
  }
  return { load, calls, loads: () => loads }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function stage(ids: string[]) {
  const root = document.createElement('div')
  for (const id of ids)
    root.appendChild(document.createElement('div')).setAttribute('data-el-id', id)
  return root
}

describe('light fields on the preview stage', () => {
  afterEach(() => vi.restoreAllMocks())

  it("the preview stage draws a light field at the element's clock over its box", async () => {
    // jsdom has no 2D context: any object stands in for it
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as CanvasRenderingContext2D,
    )
    const own = lightField('f', { time: { start: 500 } })
    const group: CanvasElement = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      rotation: 0,
      opacity: 1,
      time: { start: 300 },
      children: [lightField('n')],
    }
    const hidden = lightField('h', { hidden: true })
    const page: Page = { ...createPage(), elements: [own, group, hidden] }
    const root = stage(['f', 'n', 'h'])
    const fake = fakeDraw()
    const fields = stageLightFields(fake.load)
    fields.sync(root, page, 1500, 0.5)
    await tick()
    // loaded once, then drawn at each one's clock: its own time, its group's
    expect(fake.loads()).toBe(1)
    expect(fake.calls).toEqual([
      { ms: 1000, width: 200, height: 100, field: FIELD },
      { ms: 1200, width: 200, height: 100, field: FIELD },
    ])
    const canvas = root.querySelector<HTMLCanvasElement>(
      '[data-el-id="f"] canvas[data-lightfield-clip]',
    )
    expect(canvas).not.toBeNull()
    expect(canvas!.width).toBe(200)
    expect(canvas!.style.position).toBe('absolute')
    expect(canvas!.style.pointerEvents).toBe('none')
    expect(root.querySelector('[data-el-id="h"] canvas')).toBeNull()
    // every sync draws again at the stage's time and the stage's scale; before its clock, 0
    fake.calls.length = 0
    fields.sync(root, page, 250, 1)
    expect(fake.calls.map((c) => [c.ms, c.width])).toEqual([
      [0, 400],
      [0, 400],
    ])
    expect(fake.loads()).toBe(1)
    // the element gone: its canvas goes; closing takes the rest away
    fields.sync(root, { ...page, elements: [group] }, 250, 1)
    expect(root.querySelector('[data-el-id="f"] canvas')).toBeNull()
    expect(root.querySelector('[data-el-id="n"] canvas')).not.toBeNull()
    fields.close()
    expect(root.querySelector('canvas')).toBeNull()
  })

  it('a scene without a light field loads nothing and a canvas stays within 2048 px', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as unknown as CanvasRenderingContext2D,
    )
    const fake = fakeDraw()
    const fields = stageLightFields(fake.load)
    fields.sync(stage([]), { ...createPage(), elements: [] }, 0, 1)
    await tick()
    expect(fake.loads()).toBe(0)
    const big = lightField('b', { width: 4000, height: 1000 })
    fields.sync(stage(['b']), { ...createPage(), elements: [big] }, 0, 1)
    await tick()
    expect(fake.calls.at(-1)).toMatchObject({ width: 2048, height: 512 })
  })
})
