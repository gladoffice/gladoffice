// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Content-aware fill's ways in (docs/spec/image-editor.md, Tools › Content-aware fill, and the
// Tool rail's Content-aware fill tool; owner report, 2026-12-04): a black brush dot on a white
// picture, a rectangle selection round it, then the fill. The real fill runs in this thread
// (there is no Worker in jsdom), as the command line's `inProcessFill` does.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, inProcessFill } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { at, boxMask, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

vi.mock('../src/patch', async (actual) => {
  const real = await actual<typeof import('../src/patch')>()
  // patchmatch, not src/agent: the agent imports this module, which is still being made
  const { inpaint } = await import('../src/patchmatch')
  const here: import('../src/patch').Fill = async (picture, hole) => {
    inpaint(picture, hole, 1)
    return picture.data
  }
  return {
    ...real,
    fillSelection: (...args: Parameters<typeof real.fillSelection>) => {
      const [p, mask, fill, ...rest] = args
      return real.fillSelection(p, mask, fill ?? here, ...rest)
    },
  }
})

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const WHITE = [255, 255, 255, 255]

/** a white 40 × 30 picture with a black 4 × 4 dot at (18, 13) */
function dotted(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
  doc.edit('brush', (p) => {
    for (let y = 13; y < 17; y++)
      for (let x = 18; x < 22; x++) p.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
  })
  return doc
}

const dotGone = (doc: PictureDoc) => {
  for (let y = 13; y < 17; y++)
    for (let x = 18; x < 22; x++) expect(at(doc.layer.pixels, x, y), `${x}, ${y}`).toEqual(WHITE)
}

/** the 40 × 30 picture sits at (180, 135) at 100 %: a drag through picture points */
async function drag(canvas: HTMLElement, points: [number, number][]) {
  const [first, ...rest] = points
  const xy = ([x, y]: [number, number]) => ({ clientX: 180 + x, clientY: 135 + y })
  await fireEvent.pointerDown(canvas, { ...xy(first!), button: 0, buttons: 1, pointerId: 1 })
  for (const p of rest) await fireEvent.pointerMove(canvas, { ...xy(p), buttons: 1, pointerId: 1 })
  await fireEvent.pointerUp(canvas, { ...xy(points.at(-1)!), button: 0, pointerId: 1 })
}

/** Rectangle select (M) round the dot */
async function selectAround($: (s: string) => HTMLElement | null) {
  await press('m')
  await waitFor(() =>
    expect($('[data-pe-group][aria-pressed="true"]')!.dataset.peTool).toBe('selectRect'),
  )
  await drag($('[data-pe-canvas]')!, [
    [14, 9],
    [20, 15],
    [26, 21],
  ])
}

/** the Healing group's Content-aware fill tool, from its flyout */
async function chooseFillTool($: (s: string) => HTMLElement | null) {
  await fireEvent.contextMenu($('[data-pe-group="healing"]')!)
  await fireEvent.click(await found($, '[data-pe-flyout-tool="contentAwareFill"]', 10_000))
  await waitFor(() =>
    expect($('[data-pe-group][aria-pressed="true"]')!.dataset.peTool).toBe('contentAwareFill'),
  )
}

describe('Content-aware fill', () => {
  it('Select › Content-aware fill fills a brush dot inside a rectangle selection at once', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await selectAround($)
    await clickMenu($, 'select')
    const row = $('[data-pe-menu-fill]')!
    expect(row.getAttribute('title')).toBe('Fill the selection from the area around it')
    await fireEvent.click(row)
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual([
        'brush',
        'selectRect',
        'contentAwareFill',
      ]),
    )
    dotGone(doc)
    // the selection stays
    expect(doc.selection?.[15 * 40 + 20]).toBe(255)
  })

  it('Edit › Content-aware fill fills the selection at once too', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await selectAround($)
    await clickMenu($, 'edit')
    await fireEvent.click($('[data-pe-edit-fill]')!)
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual([
        'brush',
        'selectRect',
        'contentAwareFill',
      ]),
    )
    dotGone(doc)
  })

  it('Content-aware fill is disabled without a selection and says to select an area first', async () => {
    const { $ } = mountEditor({ doc: dotted() })
    await clickMenu($, 'select')
    const row = $<HTMLButtonElement>('[data-pe-menu-fill]')!
    expect(row.disabled).toBe(true)
    expect(row.getAttribute('title')).toBe('Select an area first')
    await clickMenu($, 'select')
    await clickMenu($, 'edit')
    expect($<HTMLButtonElement>('[data-pe-edit-fill]')!.disabled).toBe(true)
    expect($('[data-pe-edit-fill]')!.getAttribute('title')).toBe('Select an area first')
    await clickMenu($, 'edit')
    // the tool's Fill selection button says the same
    await chooseFillTool($)
    const button = await found<HTMLButtonElement>($, '[data-pe-fill]')
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('Select an area first')
  })

  it('Shift+Backspace fills the selection by Content-aware fill', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await selectAround($)
    await press('Backspace', { shiftKey: true })
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual([
        'brush',
        'selectRect',
        'contentAwareFill',
      ]),
    )
    dotGone(doc)
  })

  it('Shift+Backspace without a selection fills nothing and says to select an area first', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await press('Backspace', { shiftKey: true })
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Select an area first'))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
  })

  it('the Content-aware fill tool fills the inside of an outline drawn round a brush dot', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await chooseFillTool($)
    // the tool says how it is used
    await waitFor(() =>
      expect($('[data-pe-options]')!.textContent).toContain('Draw around the object to remove it'),
    )
    await drag($('[data-pe-canvas]')!, [
      [14, 9],
      [26, 9],
      [26, 21],
      [14, 21],
    ])
    await waitFor(() =>
      expect(doc.history.steps.map((s) => s.label)).toEqual(['brush', 'contentAwareFill']),
    )
    dotGone(doc)
    // the outline made no selection
    expect(doc.selection).toBeNull()
  })

  it('a straight drag with the Content-aware fill tool fills nothing and shows how to use the tool', async () => {
    const doc = dotted()
    const { $ } = mountEditor({ doc })
    await chooseFillTool($)
    // a rectangle-select habit: one diagonal drag across the dot
    await drag($('[data-pe-canvas]')!, [
      [14, 9],
      [20, 15],
      [26, 21],
    ])
    await waitFor(() =>
      expect($('.pe-notice')!.textContent).toBe('Draw around the object to remove it'),
    )
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
  })

  it("the agent's contentAwareFill fills the selection round a brush dot as the menu does", async () => {
    const doc = dotted()
    doc.selection = boxMask(40, 30, [14, 9, 26, 21])
    const result = await applyImageOps(doc, [{ op: 'contentAwareFill' }], { fill: inProcessFill })
    expect('summary' in result && result.summary[0]).toMatch(/^contentAwareFill on #0/)
    dotGone(doc)
    // without a selection it is rejected with the recipe, as the menu row is disabled
    const plain = dotted()
    const refused = await applyImageOps(plain, [{ op: 'contentAwareFill' }], {
      fill: inProcessFill,
    })
    expect('failure' in refused && refused.failure.error).toMatch(
      /no selection to fill: select what to remove first/,
    )
    expect(at(plain.layer.pixels, 20, 15)).toEqual([0, 0, 0, 255])
  })
})
