// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The depth road's route map (docs/spec/fly-through.md, 4.6): a dot a stop, dragged sideways
// for its bend and along the road for its gap, one undo step a drag; the scenery select.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { RoadFlyThrough } from '../../../types-fly-through'
import { createDocument } from '../../../utils/factory'
import Panel from './Panel.svelte'
import { pick, rows } from '../../../../tests/select'

function deck() {
  const doc = createDocument({ width: 1920, height: 1080 })
  const first = doc.pages[0]!
  doc.pages = ['a', 'b', 'c'].map((id) => ({ ...first, id, elements: [] }))
  doc.flyThrough = { kind: 'road', theme: 'neon', stops: { b: { bend: 0.2 } } }
  editor.loadDoc(doc)
}

const road = () => editor.doc.flyThrough as RoadFlyThrough

/** the map is 200 × 260 units; laid out at that size in px */
function layout(svg: SVGSVGElement) {
  svg.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 200, height: 260, right: 200, bottom: 260, x: 0, y: 0 }) as DOMRect
}

beforeEach(deck)
afterEach(() => document.body.replaceChildren())

describe('depth road route map', () => {
  it('a dot a stop; dragging one sideways bends the road and along it sets its gap, one undo step', async () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'b' } })
    const svg = container.querySelector<SVGSVGElement>('[data-route-map]')!
    layout(svg)
    const dots = container.querySelectorAll('[data-road-stop]')
    expect([...dots].map((d) => d.getAttribute('data-road-stop'))).toEqual(['a', 'b', 'c'])
    expect(container.querySelector('[data-road-stop="b"]')!.classList).toContain('current')
    const past = editor.past.length
    const dot = container.querySelector('[data-road-stop="b"]')!
    // the map fits 6000 units of road in 224 px: 26.8 units a px
    await fireEvent.pointerDown(dot, { button: 0, clientX: 100, clientY: 100, pointerId: 1 })
    await fireEvent.pointerMove(dot, { clientX: 141, clientY: 90, pointerId: 1 })
    await fireEvent.pointerMove(dot, { clientX: 182, clientY: 80, pointerId: 1 })
    expect(editor.past.length).toBe(past)
    await fireEvent.pointerUp(dot, { pointerId: 1 })
    flushSync()
    expect(editor.past.length).toBe(past + 1)
    const b = road().stops!.b!
    // 82 px to the right of 82 px a half width: a whole bend more, held at 1
    expect(b.bend).toBe(1)
    expect(b.gap).toBeCloseTo(3000 + 20 * (6000 / 224), -1)
    editor.undo()
    expect(road().stops!.b).toEqual({ bend: 0.2 })
  })

  it('the scenery picker lists the four ice themes by name', () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'a' } })
    const offered = rows(container.querySelector('[data-command="fly-through.road.Scenery"]')!)
    for (const [id, name] of [
      ['ice-forest', 'Forest ice track'],
      ['ice-alpine', 'Alpine ice track'],
      ['ice-night', 'Floodlit ice track'],
      ['ice-oval', 'Ice oval'],
    ] as const) {
      expect(offered.find((o) => o.label === name)?.value).toBe(id)
    }
  })

  it('the arrow keys move a stop, and the scenery select sets the theme, one undo step each', async () => {
    const { container } = render(Panel, { props: { target: {}, stop: 'a' } })
    const past = editor.past.length
    await fireEvent.keyDown(container.querySelector('[data-road-stop="c"]')!, { key: 'ArrowLeft' })
    expect(road().stops!.c).toEqual({ bend: -0.05 })
    await fireEvent.keyDown(container.querySelector('[data-road-stop="c"]')!, { key: 'ArrowUp' })
    expect(road().stops!.c).toEqual({ bend: -0.05, gap: 3100 })
    const select = container.querySelector('[data-command="fly-through.road.Scenery"]')!
    expect(rows(select).map((o) => o.value)).toEqual([
      'neon',
      'sunset',
      'night',
      'snow',
      'circuit',
      'ice-forest',
      'ice-alpine',
      'ice-night',
      'ice-oval',
    ])
    pick(select, 'night')
    expect(road().theme).toBe('night')
    expect(editor.past.length).toBe(past + 3)
  })
})
