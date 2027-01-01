// SPDX-License-Identifier: Apache-2.0
// A long score's systems (docs/spec/music/editor.md, Long scores).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LaidSystem } from '../src/layout'
import { ALL_KEPT, SystemDrawing } from '../src/near-systems'
import type { DrawnBar, SystemSpec } from '../src/notation-types'

const report = new Map<Element, (near: boolean) => void>()
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(target: Element) {
        report.set(target, (near) => this.callback([{ isIntersecting: near }]))
      }
      disconnect() {}
    },
  )
})
afterEach(() => {
  report.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const laid = (count: number, version = '') =>
  Array.from({ length: count }, (_, i): LaidSystem => {
    const spec = {
      staffTops: [100, 250],
      staves: [
        { track: 'melody', clef: 'treble', tieIn: false },
        { track: 'low', clef: 'bass', tieIn: false },
      ],
      bars: [{ section: 'a', bar: i + 1, x: 20, width: 300, ticks: 1920 }],
      timeSig: [4, 4],
    } as unknown as SystemSpec
    return { key: `${i}${version}`, spec, bars: [] }
  })

function setup(count: number) {
  const targets = Array.from({ length: count }, () => document.createElement('div'))
  let places: (DrawnBar[] | undefined)[] = []
  const drawing = new SystemDrawing(
    (i) => targets[i],
    (next) => (places = next),
  )
  const draw = vi.fn((target: HTMLElement, spec: SystemSpec): DrawnBar[] => {
    target.replaceChildren(document.createElement('svg'))
    return [{ ...spec.bars[0], drawn: true } as unknown as DrawnBar]
  })
  const show = (from: number, to: number) =>
    targets.forEach((target, i) => report.get(target)?.(from <= i && i < to))
  const shown = () => targets.flatMap((target, i) => (target.hasChildNodes() ? [i] : []))
  const frames = (n = count) => {
    for (let i = 0; i < n; i++) vi.advanceTimersToNextFrame()
  }
  drawing.watch(count)
  return { drawing, draw, show, shown, frames, places: () => places }
}

it('a long score draws the systems near the view only, and places the bars of all', () => {
  const count = ALL_KEPT + 20
  const { drawing, draw, show, shown, frames, places } = setup(count)
  drawing.start(laid(count), draw)
  // every bar has its place before anything is drawn
  expect(places()).toHaveLength(count)
  expect(places()[70]![0]).toMatchObject({ sketch: true, section: 'a', bar: 71, x: 20, width: 300 })
  expect(places()[70]![0]!.staves.map((s) => [s.track, s.top, s.bottom])).toEqual([
    ['melody', 140, 180],
    ['low', 290, 330],
  ])
  show(0, 3)
  frames()
  expect(shown()).toEqual([0, 1, 2])
  expect(draw).toHaveBeenCalledTimes(3)
  expect(places()[2]![0]).not.toHaveProperty('sketch')
  // scrolled: what was near keeps the places it was drawn at
  show(70, 72)
  frames()
  expect(shown()).toEqual([70, 71])
  expect(places()[2]![0]).not.toHaveProperty('sketch')
  show(0, 2)
  frames()
  expect(shown()).toEqual([0, 1])
})

it('an edit of a long score draws what is near, one system a frame', () => {
  const count = ALL_KEPT + 20
  const { drawing, draw, show, frames, places } = setup(count)
  const stop = drawing.start(laid(count), draw)
  show(10, 13)
  frames()
  stop()
  draw.mockClear()
  drawing.start(laid(count, ' edited'), draw)
  // the old places hold until the new drawing
  expect(places()[10]![0]).not.toHaveProperty('sketch')
  expect(places()[40]![0]).toHaveProperty('sketch')
  frames(2)
  expect(draw).toHaveBeenCalledTimes(2)
  frames()
  expect(draw).toHaveBeenCalledTimes(3)
})

it('a shorter score keeps every system drawn', () => {
  const { drawing, draw, show, shown, frames, places } = setup(ALL_KEPT)
  drawing.start(laid(ALL_KEPT), draw)
  expect(places()[5]).toBeUndefined()
  frames()
  show(0, 1)
  expect(shown()).toHaveLength(ALL_KEPT)
})

it('a system that cannot be drawn does not stop the others', () => {
  const { drawing, draw, shown, frames } = setup(3)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  draw.mockImplementationOnce(() => {
    throw new Error('no glyph')
  })
  drawing.start(laid(3), draw)
  frames(10)
  expect(draw).toHaveBeenCalledTimes(3)
  expect(shown()).toEqual([1, 2])
})
