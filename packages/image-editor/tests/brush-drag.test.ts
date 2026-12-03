// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A painting tool's drag (docs/spec/image-editor.md, Tools › Smoothing): the stroke starts at
// the press point, follows the pointer from its first move, and ends at the release point,
// with the default smoothing (10 %, as Photoshop's: a 6 px string at 100 %). Brush, Eraser and Smudge are
// dragged on the editor's canvas; the brush-like and retouch tools through their handlers.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { paint } from '../src/packs/paint'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { blur, sharpen } from '../src/tools/focus.svelte'
import { heal } from '../src/tools/heal'
import { spotHeal } from '../src/tools/spot-heal'
import { stamp } from '../src/tools/stamp'
import { burn, dodge } from '../src/tools/tone.svelte'
import { at, found, mountEditor, solid, stubBrowser } from './harness'

/** an 80 × 30 picture fits the 400 × 300 viewport at 100 %, its top-left corner at (160, 135) */
const W = 80
const H = 30
const LEFT = (400 - W) / 2
const TOP = (300 - H) / 2
/** the drag: from A to B along y = 15, the first move 10 px */
const A = 10
const FIRST = 20
const B = 60
const Y = 15
/** the brush: 16 px across */
const R = 8

/** the right edge of every box the stroke's edits touched so far */
function touched(doc: PictureDoc) {
  const seen = { right: -Infinity }
  const begin = doc.begin.bind(doc)
  vi.spyOn(doc, 'begin').mockImplementation((...args) => {
    const edit = begin(...args)
    const touch = edit.touch.bind(edit)
    edit.touch = (x0, y0, x1, y1) => {
      seen.right = Math.max(seen.right, x1)
      touch(x0, y0, x1, y1)
    }
    return edit
  })
  return seen
}

describe('painting drag', () => {
  beforeEach(stubBrowser)
  afterEach(() => vi.restoreAllMocks())

  const grey = () => new PictureDoc(W, H, solid(W, H, [128, 128, 128, 255]))
  const event = (x: number, buttons = 1) => ({
    clientX: LEFT + x,
    clientY: TOP + Y,
    button: 0,
    buttons,
    pointerId: 1,
  })
  /** a drag on the canvas: a press at A, a first move, the way to B, a release at B */
  async function dragCanvas(canvas: HTMLElement, seen: { right: number }) {
    await fireEvent.pointerDown(canvas, event(A))
    const pressed = seen.right
    await fireEvent.pointerMove(canvas, event(FIRST))
    const first = seen.right
    for (let x = FIRST + 2; x <= B; x += 2) await fireEvent.pointerMove(canvas, event(x))
    await fireEvent.pointerUp(canvas, event(B, 0))
    return { pressed, first, end: seen.right }
  }

  it('the smoothing is 10 % by default', async () => {
    const { $ } = mountEditor()
    expect((await found<HTMLInputElement>($, '[data-pe-smoothing]', 5000)).value).toBe('10')
  })

  it('a brush drag paints from the press point, follows the pointer from the first move and ends at the release', async () => {
    const { doc, $ } = mountEditor({ doc: new PictureDoc(W, H, solid(W, H, [255, 255, 255, 255])) })
    const canvas = $('[data-pe-canvas]')!
    const painted = (x: number) => at(doc.layer.pixels, x, Y)[0]! < 250
    await fireEvent.pointerDown(canvas, event(A))
    expect(painted(A)).toBe(true)
    expect(painted(A + R + 2)).toBe(false)
    // a first move inside the string's radius already carries the stroke along
    await fireEvent.pointerMove(canvas, event(FIRST))
    expect(painted(A + R + 2)).toBe(true)
    for (let x = FIRST + 2; x <= B; x += 2) await fireEvent.pointerMove(canvas, event(x))
    await fireEvent.pointerUp(canvas, event(B, 0))
    // the stroke reaches the release point, one step
    for (let x = A; x <= B; x += 5) expect(painted(x), `x ${x}`).toBe(true)
    expect(painted(B + R + 2)).toBe(false)
    expect(doc.history.steps).toHaveLength(1)
  })

  it('an eraser and a smudge drag follow the pointer from the first move and end at the release', async () => {
    const { doc, $ } = mountEditor({ doc: grey(), packs: [paint] })
    const canvas = $('[data-pe-canvas]')!
    const seen = touched(doc)
    // the eraser (E)
    await fireEvent.keyDown(document.body, { key: 'e', bubbles: true })
    await waitFor(
      () => expect($('[data-pe-group="eraser"]')!.getAttribute('aria-pressed')).toBe('true'),
      { timeout: 10_000 },
    )
    let drag = await dragCanvas(canvas, seen)
    expect(drag.first).toBeGreaterThan(drag.pressed)
    expect(drag.end).toBeGreaterThan(B + R / 2)
    // the smudge, from the blur group's flyout
    seen.right = -Infinity
    await fireEvent.contextMenu($('[data-pe-group="blur"]')!)
    // the flyout's module loads when one first opens
    await vi.waitFor(() => expect($('[data-pe-flyout-tool="smudge"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    await fireEvent.click($('[data-pe-flyout-tool="smudge"]')!)
    drag = await dragCanvas(canvas, seen)
    expect(drag.first).toBeGreaterThan(drag.pressed)
    expect(drag.end).toBeGreaterThan(B + R / 2)
    expect(doc.history.steps).toHaveLength(2)
  })

  function context(doc: PictureDoc): ToolContext {
    return {
      doc,
      view: { zoom: 1, x: 0, y: 0 },
      colors: { foreground: '#000000', background: '#ffffff' },
      brush: { size: 2 * R, opacity: 100, hardness: 70, smoothing: 40, strength: 50 },
      version: 0,
      busy: false,
      async quiesce(this: { busy: boolean }) {
        this.busy = true
      },
      release(this: { busy: boolean }) {
        this.busy = false
      },
      cancellable: () => new AbortController().signal,
      percent: (share: number) => `${Math.round(share * 100)}%`,
      select() {},
      setSelection() {},
      recomposite() {},
      draw() {},
      notice() {},
      t: (k: string) => k,
      snapshot: () => doc.flatten(),
      rgb: () => [0, 0, 0],
      dialog() {},
      undo: () => doc.undo(),
      redo: () => doc.redo(),
    } as unknown as ToolContext
  }
  const p = (x: number, extra: Partial<ToolPointer> = {}): ToolPointer => ({
    x,
    y: Y,
    sx: x,
    sy: Y,
    pressure: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    shift: false,
    alt: false,
    mod: false,
    clicks: 1,
    points: [{ x, y: Y, pressure: 1 }],
    ...extra,
  })
  async function dragTool(tool: ToolHandler, seen: { right: number }) {
    tool.down(p(A))
    const pressed = seen.right
    tool.move(p(FIRST))
    const first = seen.right
    for (let x = FIRST + 1; x <= B; x++) tool.move(p(x))
    await tool.up(p(B, { buttons: 0 }))
    return { pressed, first, end: seen.right }
  }

  const brushLike = { blur, sharpen, dodge, burn, stamp, heal }
  for (const [name, make] of Object.entries(brushLike)) {
    it(`a ${name} drag follows the pointer from the first move and ends at the release`, async () => {
      const doc = grey()
      const seen = touched(doc)
      const tool = make(context(doc)) as ToolHandler
      if (name === 'stamp' || name === 'heal') {
        // the source: an Alt-click
        tool.down(p(40, { alt: true }))
        await tool.up(p(40, { alt: true, buttons: 0 }))
      }
      const drag = await dragTool(tool, seen)
      expect(drag.pressed).toBeLessThanOrEqual(A + R + 1)
      expect(drag.first).toBeGreaterThan(drag.pressed)
      expect(drag.end).toBeGreaterThan(B + R / 2)
      expect(doc.history.steps).toHaveLength(1)
    })
  }

  it('a spot healing drag marks the area up to the release point', async () => {
    const doc = grey()
    let left = Infinity
    let right = -Infinity
    const tool = spotHeal(context(doc), async (picture, hole) => {
      // the hole is the marked area, in the part of the picture handed to the fill
      for (let i = 0; i < hole.length; i++)
        if (hole[i]) {
          left = Math.min(left, i % picture.width)
          right = Math.max(right, i % picture.width)
        }
      return picture.data
    }) as ToolHandler
    await dragTool(tool, { right: 0 })
    await waitFor(() => expect(doc.history.steps).toHaveLength(1))
    // the marks reach the release point: the hole is as wide as the whole drag and a brush
    expect(right - left).toBeGreaterThanOrEqual(B - A + R)
  })
})
