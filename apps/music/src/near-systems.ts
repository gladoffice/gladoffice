// SPDX-License-Identifier: Apache-2.0
import { TICKS_PER_WHOLE } from '@gladoffice/music-core'
import { nearView } from '@gladoffice/ui/in-view'
import type { LaidSystem } from './layout'
import type { DrawnBar, SystemSpec, SystemSteps } from './notation-types'

/** A score of more systems draws only those near the view: a symphony's make a million elements. */
export const ALL_KEPT = 60

/** ms a frame draws on for: the systems of most scores are whole in one, a symphony's is not */
const SLICE = 24

/** A system's bars where the layout puts them, without the notes: only a drawing places those. */
function sketch({ staves, staffTops, bars, key, timeSig }: SystemSpec): DrawnBar[] {
  const lines = staves.map(({ track, staff = track, clef, transpose }, s) => {
    // a stave's first line is four spaces under its top
    const top = (staffTops?.[s] ?? 0) + 40
    return { track, staff, clef, transpose, top, bottom: top + 40, events: [] }
  })
  return bars.map((bar) => {
    const time = bar.timeSig ?? timeSig
    return {
      sketch: true,
      section: bar.section,
      bar: bar.bar,
      x: bar.x,
      width: bar.width,
      notesX: bar.x,
      ticks: bar.ticks ?? (time[0] * TICKS_PER_WHOLE) / time[1],
      timeSig: time,
      key: bar.key ?? key,
      staves: lines,
    }
  })
}

/**
 * Draws a score's systems, one per frame, and one of many staves over several, so no long task
 * holds the page. In a long score only those near the view are drawn, and the drawing is taken
 * away while they are far from it.
 */
export class SystemDrawing {
  private near = new Set<number>()
  private places: (DrawnBar[] | undefined)[] = []
  /** the systems' keys that `places` and the drawings are of */
  private placed: string[] = []
  private shown: (string | undefined)[] = []
  /** the system being drawn, off the page until it is whole */
  private half: { i: number; key: string; sheet: HTMLElement; steps: SystemSteps } | undefined
  private next = () => {}

  constructor(
    private target: (index: number) => HTMLElement | undefined,
    /** the places of every system's bars, some of them new */
    private onPlaces: (places: (DrawnBar[] | undefined)[]) => void,
  ) {}

  /** Draws what differs in `systems`; returns what ends it. */
  start(
    systems: LaidSystem[],
    draw: (target: HTMLElement, spec: SystemSpec) => SystemSteps,
  ): () => void {
    const long = systems.length > ALL_KEPT
    const wanted = (i: number) => !long || this.near.has(i)
    this.placed.length = this.shown.length = systems.length
    this.places = systems.map(({ key, spec }, i) => {
      if (this.placed[i] === key || wanted(i)) return this.places[i]
      this.placed[i] = key
      return sketch(spec)
    })
    this.onPlaces(this.places)
    let frame = 0
    const step = () => {
      frame = 0
      // passed by, or gone with an edit; one that only changed is finished, so that edits quicker
      // than a drawing do not put it off for ever
      if (this.half && !(this.half.i < systems.length && wanted(this.half.i))) this.half = undefined
      if (!this.half) {
        const i = systems.findIndex(({ key }, i) => wanted(i) && this.shown[i] !== key)
        if (i < 0) return
        const { key, spec } = systems[i]!
        const sheet = document.createElement('div')
        this.half = { i, key, sheet, steps: draw(sheet, spec) }
      }
      const { i, key, sheet, steps } = this.half
      const target = this.target(i)
      if (!target) return void (this.half = undefined)
      const until = performance.now() + SLICE
      try {
        let now = steps.next()
        while (!now.done && performance.now() < until) now = steps.next()
        if (!now.done) return this.next()
        const bars = now.value
        target.replaceChildren(...sheet.childNodes)
        this.places = this.places.map((was, at) => (at === i ? bars : was))
        this.onPlaces(this.places)
      } catch (error) {
        console.warn(error)
      }
      this.half = undefined
      this.shown[i] = this.placed[i] = key
      this.next()
    }
    this.next = () => void (frame ||= requestAnimationFrame(step))
    this.next()
    return () => {
      cancelAnimationFrame(frame)
      this.next = () => {}
    }
  }

  /** Follows which of a long score's `count` systems are near the view; returns what ends it. */
  watch(count: number): () => void {
    if (count <= ALL_KEPT) return () => {}
    const stops = Array.from({ length: count }, (_, i) => {
      const target = this.target(i)!
      const seen = (near: boolean) => {
        if (near) {
          this.near.add(i)
          this.next()
        } else {
          this.near.delete(i)
          this.shown[i] = undefined
          target.replaceChildren()
        }
      }
      const root = target.closest('.music-score')
      return nearView(seen, { root, rootMargin: '1500px 0px' })(target)
    })
    return () => stops.forEach((stop) => stop?.())
  }
}
