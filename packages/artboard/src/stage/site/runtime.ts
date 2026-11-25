// SPDX-License-Identifier: Apache-2.0
/**
 * The stage runtime of an exported deck or website (docs/spec/slides-stage.md, 2.5 and 5):
 * built per kind into `js/stage-<kind>.js` (`./<kind>.ts`, the worker pipeline). It reads the
 * stage from `<script type="application/json" id="gladoffice-stage">` and drives the kind's
 * layer: a deck from the deck runtime's `gladoffice:slide` events (the move replaces the
 * transition, the slides laid out by the kind's planes, the builds held until it arrives), a
 * website page from its scroll. Our own code: no third-party animation library.
 */
import type { Stage } from '../../types-stage'
import type { StageKindModule, StageLayer } from '../kind'
import { scrollT } from '../driver'
import { playStageMove } from '../play'
import { stageTrack, type StageStopRef, type Track } from '../track'

/** what the export writes into `#gladoffice-stage` */
export interface StageData {
  /** a deck plays its moves on slide changes; a website page follows its scroll */
  host: 'deck' | 'site'
  stage: Stage
  stops: StageStopRef[]
  /** the frame: the deck's slide size, or the website's design size */
  width: number
  height: number
  /** a website: each section's still (its address), for reduced motion */
  stills?: string[]
}

/** the deck runtime's event on every slide change (export/html/shells.ts DECK_RUNTIME) */
export interface SlideEventDetail {
  from: number
  to: number
  how: 'forward' | 'back'
  /** the slide's builds wait for this promise */
  hold(arrival: Promise<unknown>): void
}

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** phones and coarse pointers without hover: the light mode (2.6) */
const lightMode = () =>
  typeof matchMedia === 'function' &&
  (matchMedia('(max-width: 640px)').matches ||
    matchMedia('(pointer: coarse) and (hover: none)').matches)

/** the stage's data on the page, or null */
export function readStageData(doc: Document = document): StageData | null {
  const node = doc.getElementById('gladoffice-stage')
  try {
    return node ? (JSON.parse(node.textContent ?? '') as StageData) : null
  } catch {
    return null
  }
}

/** a frame-filling layer host, first in `parent` (behind what follows) */
function layerHost(parent: HTMLElement, width: number, height: number): HTMLElement {
  const host = parent.ownerDocument.createElement('div')
  host.className = 'gladoffice-stage-layer'
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none`
  parent.prepend(host)
  return host
}

/** a deck: the layer behind the slides, a move on every slide change */
export function runDeck(kind: StageKindModule, data: StageData, doc: Document = document) {
  const stageBox = doc.querySelector<HTMLElement>('.artboard-stage')
  if (!stageBox) return
  const slides = [...doc.querySelectorAll<HTMLElement>('.artboard-slide')]
  const track = stageTrack(data.stage, data.stops, data)
  const reduced = reducedMotion()
  const layer = kind.mount(layerHost(stageBox, data.width, data.height), data.stage, track, {
    width: data.width,
    height: data.height,
    mode: 'show',
    reduced,
    light: lightMode(),
  })
  // the live layer draws: the slides' stills step aside
  stageBox.classList.add('gladoffice-stage-live')
  let at = Math.max(
    0,
    slides.findIndex((s) => s.classList.contains('is-current')),
  )
  layer.draw(at)
  let abort: AbortController | null = null
  const clear = () => {
    for (const s of slides) {
      s.style.removeProperty('display')
      s.style.removeProperty('transform')
      s.style.removeProperty('opacity')
      s.style.removeProperty('z-index')
    }
  }
  doc.addEventListener('gladoffice:slide', (event) => {
    const { from, to, hold } = (event as CustomEvent<SlideEventDetail>).detail
    abort?.abort()
    clear()
    const start = from >= 0 ? at : to
    at = to
    if (reduced || start === to) return layer.draw(to)
    const controller = (abort = new AbortController())
    hold(
      playStageMove({
        track,
        kind,
        layer,
        from: start,
        to,
        reduced,
        signal: controller.signal,
        onPlanes(shots) {
          const shown = new Set(shots.map((p) => p.index))
          for (const [i, s] of slides.entries()) {
            const shot = shots.find((p) => p.index === i)
            if (!shot) {
              if (!shown.has(i)) s.style.removeProperty('display')
              continue
            }
            s.style.display = 'block'
            s.style.transform = shot.transform
            s.style.opacity = String(shot.opacity)
            s.style.zIndex = String(shot.z)
          }
        },
      }).then(() => {
        if (abort === controller) clear()
      }),
    )
  })
  return layer
}

/**
 * A kind's parts that move on the page's scroll timeline where the browser has one (2.5):
 * written for the layer in `host` at load and on every resize; false where it has none
 */
export type ScrollLinked = (
  host: HTMLElement,
  track: Track,
  tops: readonly number[],
  max: number,
  light: boolean,
) => boolean

/** a website page: a sticky backdrop the viewport's size, the camera on the scroll */
export function runSite(
  kind: StageKindModule,
  data: StageData,
  doc: Document = document,
  linked?: ScrollLinked,
) {
  const backdrop = doc.querySelector<HTMLElement>('.gladoffice-stage-backdrop')
  const sections = data.stops
    .map((s) => doc.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(s.id)}"]`))
    .filter((el): el is HTMLElement => !!el)
  if (!backdrop || !sections.length) return
  const still = backdrop.querySelector<HTMLImageElement>('img')
  const win = doc.defaultView!
  let tops: number[] = []
  let max = 0
  const measure = () => {
    max = doc.documentElement.scrollHeight - win.innerHeight
    tops = sections.map((el) => Math.min(max, el.getBoundingClientRect().top + win.scrollY))
  }
  measure()
  const frame = () => ({ width: win.innerWidth, height: win.innerHeight })
  let track: Track = stageTrack(data.stage, data.stops, frame())
  if (reducedMotion()) {
    // section stills, cut as each section's top passes the middle of the viewport
    const cut = () => {
      const middle = win.scrollY + win.innerHeight / 2
      let i = 0
      while (i + 1 < tops.length && tops[i + 1]! <= middle) i++
      const src = data.stills?.[i]
      if (still && src && still.getAttribute('src') !== src) still.src = src
    }
    win.addEventListener('scroll', cut, { passive: true })
    win.addEventListener('resize', () => (measure(), cut()))
    return cut()
  }
  const light = lightMode()
  const host = layerHost(backdrop, ...size(frame()))
  const layer: StageLayer = kind.mount(host, data.stage, track, {
    ...frame(),
    mode: 'show',
    reduced: false,
    light,
  })
  linked?.(host, track, tops, max, light)
  if (still) still.style.visibility = 'hidden'
  let lastScroll = -1
  let movedAt = 0
  let queued = false
  const draw = () => {
    queued = false
    const scroll = win.scrollY
    if (scroll !== lastScroll) movedAt = performance.now()
    lastScroll = scroll
    const moving = performance.now() - movedAt < 150
    layer.draw(scrollT(track, scroll, tops), moving)
    // once more after the scroll stops, so the hero stands
    if (moving) request()
  }
  const request = () => {
    if (!queued) ((queued = true), win.requestAnimationFrame(draw))
  }
  win.addEventListener('scroll', request, { passive: true })
  const resize = () => {
    measure()
    const f = frame()
    track = stageTrack(data.stage, data.stops, f)
    host.style.width = `${f.width}px`
    host.style.height = `${f.height}px`
    layer.resize(f.width, f.height)
    layer.update(data.stage, track)
    linked?.(host, track, tops, max, light)
    request()
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(doc.body)
  else win.addEventListener('resize', resize)
  request()
  return layer
}

const size = (f: { width: number; height: number }) => [f.width, f.height] as const

/** start the page's stage with its kind, once the page has loaded */
export function startStage(kind: StageKindModule, linked?: ScrollLinked): void {
  const data = readStageData()
  if (!data) return
  if (data.host === 'deck') runDeck(kind, data)
  else runSite(kind, data, document, linked)
}
