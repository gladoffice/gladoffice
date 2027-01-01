// SPDX-License-Identifier: Apache-2.0
// A long score's systems (docs/spec/music/editor.md, Long scores).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LaidSystem } from '../src/layout'
import { ALL_KEPT, SystemDrawing } from '../src/near-systems'
import type { DrawnBar, SystemSpec, SystemSteps } from '../src/notation-types'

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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const laid = (count: number, version = '') =>
  Array.from({ length: count }, (_, i): LaidSystem => {
    const spec = {
      version,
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

/** `steps`: of 10 ms each but the last, which a system's drawing takes */
function setup(count: number, steps = 1) {
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  const targets = Array.from({ length: count }, () => document.createElement('div'))
  let places: (DrawnBar[] | undefined)[] = []
  const drawing = new SystemDrawing(
    (i) => targets[i],
    (next) => (places = next),
  )
  const draw = vi.fn(function* (target: HTMLElement, spec: SystemSpec): SystemSteps {
    const svg = document.createElement('svg')
    target.replaceChildren(svg)
    for (let step = 1; step < steps; step++) {
      now += 10
      yield
    }
    svg.textContent = (spec as { version?: string }).version ?? ''
    return [{ ...spec.bars[0], drawn: true } as unknown as DrawnBar]
  })
  const show = (from: number, to: number) =>
    targets.forEach((target, i) => report.get(target)?.(from <= i && i < to))
  const shown = () => targets.flatMap((target, i) => (target.hasChildNodes() ? [i] : []))
  const frames = (n = count) => {
    for (let i = 0; i < n; i++) vi.advanceTimersToNextFrame()
  }
  drawing.watch(count)
  return { targets, drawing, draw, show, shown, frames, places: () => places }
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

it('a system of many staves is drawn over several frames and shown when it is whole', () => {
  // 100 ms of work
  const { drawing, draw, shown, frames, places } = setup(2, 11)
  drawing.start(laid(2), draw)
  frames(3)
  expect(draw).toHaveBeenCalledTimes(1)
  expect(shown()).toEqual([])
  expect(places()[0]).toBeUndefined()
  frames(2)
  expect(shown()).toEqual([0])
  expect(places()[0]).toHaveLength(1)
  frames(5)
  expect(shown()).toEqual([0, 1])
})

it('a system the view only passes is not drawn to its end', () => {
  const count = ALL_KEPT + 20
  const { drawing, draw, show, shown, frames } = setup(count, 11)
  drawing.start(laid(count), draw)
  for (let i = 40; i > 0; i--) {
    show(i, i + 1)
    frames(1)
    expect(shown()).toEqual([])
  }
  frames(10)
  expect(shown()).toEqual([1])
})

it('edits faster than a system is drawn still show, one after the other', () => {
  const { targets, drawing, draw, frames } = setup(1, 11)
  const seen = new Set<string | null>()
  for (let edit = 1; edit <= 9; edit++) {
    const stop = drawing.start(laid(1, `edit ${edit}`), draw)
    frames(2)
    seen.add(targets[0]!.textContent)
    if (edit < 9) stop()
  }
  expect(seen.size).toBeGreaterThan(3)
  frames(10)
  expect(targets[0]!.textContent).toBe('edit 9')
})

it('a system that cannot be drawn does not stop the others', () => {
  const { drawing, draw, shown, frames } = setup(3)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  draw.mockImplementationOnce(function* () {
    yield
    throw new Error('no glyph')
  })
  drawing.start(laid(3), draw)
  frames(10)
  expect(draw).toHaveBeenCalledTimes(3)
  expect(shown()).toEqual([1, 2])
})
