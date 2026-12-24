// SPDX-License-Identifier: Apache-2.0
/**
 * The fly-through runtime of an exported deck or website (docs/spec/fly-through.md, 2.5 and 5):
 * built per kind into `js/fly-through-<kind>.js` (`./<kind>.ts`, the worker pipeline). It reads the
 * fly-through from `<script type="application/json" id="gladoffice-fly-through">` and drives the kind's
 * layer: a deck from the deck runtime's `gladoffice:slide` events (the move replaces the
 * transition, the slides laid out by the kind's planes, the builds held until it arrives), a
 * website page from its scroll. Our own code: no third-party animation library.
 */
import type { FlyThrough } from '../../types-fly-through'
import { flyThroughRuntime, type FlyThroughRuntime } from '../space/needs'
import {
  PHONE_QUERY,
  type FlyThroughKindModule,
  type FlyThroughLayer,
  type PlaneShot,
} from '../kind'
import { scrollT } from '../driver'
import { playFlyThroughMove } from '../play'
import { flyThroughTrack, type FlyThroughStopRef, type Track } from '../track'
import { revealAt } from '../reveal'
import { slidesOf } from '../slides'
import { canvasRuntime } from './canvas-hook'
import type { SiteBoards } from './boards'
import { useThemes, type FlyThroughThemes } from '../theme-registry'

/** what the export writes into `#gladoffice-fly-through` */
export interface FlyThroughData {
  /** a deck plays its moves on slide changes; a website page follows its scroll */
  host: 'deck' | 'site'
  flyThrough: FlyThrough
  stops: FlyThroughStopRef[]
  /** the frame: the deck's slide size, or the website's design size */
  width: number
  height: number
  /** a website: each section's still (its address), for reduced motion */
  stills?: string[]
  /** a deck: each stop's slide fill (CSS), painted under the live layer */
  fills?: string[]
  /** the kind's built-in pictures the export copied, by name (a space's body maps) */
  assets?: Record<string, string>
  /** a canvas: each decoration's SVG markup, by its element id (10.4); a fixed camera: each look's, by its key (13.4) */
  art?: Record<string, string>
  /** zoom reveal: the ids of the elements that reveal, by the index of their stop (11.3) */
  reveal?: Record<string, string[]>
  /** the one strip or road theme it draws (the runtime carries none of its own) */
  themes?: FlyThroughThemes
}

/**
 * Zoom reveal on the page (docs/spec/fly-through.md, 11.3): each revealing element's opacity
 * its own × `revealAt` for its stop at t (a null track: whole); `scope(i)` the node stop i's
 * elements are in (a deck's slide, a website's page)
 */
function revealer(
  data: FlyThroughData,
  scope: (index: number) => ParentNode | null,
): ((t: number, track: Track | null) => void) | null {
  if (!data.reveal) return null
  const nodes = Object.entries(data.reveal).map(([i, ids]) => {
    const box = scope(Number(i))
    const els = ids.flatMap((id) => {
      const el = box?.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)
      return el ? [{ el, own: el.style.opacity }] : []
    })
    return { index: Number(i), els }
  })
  return (t, track) => {
    for (const { index, els } of nodes) {
      const r = track ? revealAt(track, t, index) : 1
      for (const { el, own } of els)
        el.style.opacity = r >= 1 ? own : String((own === '' ? 1 : Number(own)) * r)
    }
  }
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

/** the fly-through's data on the page, or null */
export function readFlyThroughData(doc: Document = document): FlyThroughData | null {
  const node = doc.getElementById('gladoffice-fly-through')
  try {
    return node ? (JSON.parse(node.textContent ?? '') as FlyThroughData) : null
  } catch {
    return null
  }
}

/**
 * Every fly-through on the page with the root it belongs to: the page's own (`#gladoffice-fly-through`,
 * the document), or each page's of a single file of several pages (`[data-gladoffice-fly-through]`,
 * its `[data-html-page]` root)
 */
export function readFlyThroughBlocks(
  doc: Document = document,
): { data: FlyThroughData; root: Document | HTMLElement }[] {
  const out: { data: FlyThroughData; root: Document | HTMLElement }[] = []
  for (const node of doc.querySelectorAll(
    '#gladoffice-fly-through, [data-gladoffice-fly-through]',
  )) {
    try {
      const data = JSON.parse(node.textContent ?? '') as FlyThroughData
      const root = node.id ? doc : node.closest<HTMLElement>('[data-html-page]')
      if (root) out.push({ data, root })
    } catch {
      // a broken block is left out
    }
  }
  return out
}

/** a frame-filling layer host, first in `parent` (behind what follows) */
function layerHost(parent: HTMLElement, width: number, height: number): HTMLElement {
  const host = parent.ownerDocument.createElement('div')
  host.className = 'gladoffice-fly-through-layer'
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none`
  parent.prepend(host)
  return host
}

/**
 * The slides' fills under a deck's live layer (page fill, fly-through, elements, as Present draws
 * them; the slides' own are transparent while the layer draws): the fill of the stop at or
 * before t, and the next one's over it by the move's progress
 */
function fillHost(parent: HTMLElement, data: FlyThroughData): ((t: number) => void) | null {
  const fills = data.fills
  if (!fills?.length) return null
  const box = parent.ownerDocument.createElement('div')
  box.className = 'gladoffice-fly-through-fills'
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = `position:absolute;left:0;top:0;width:${data.width}px;height:${data.height}px;pointer-events:none`
  const [under, over] = [0, 1].map(() => {
    const el = parent.ownerDocument.createElement('div')
    el.style.cssText = 'position:absolute;inset:0'
    box.append(el)
    return el
  })
  parent.prepend(box)
  return (t) => {
    const a = Math.max(0, Math.min(fills.length - 1, Math.floor(t)))
    const b = Math.min(fills.length - 1, a + 1)
    under!.style.background = fills[a] ?? 'transparent'
    over!.style.background = fills[b] ?? 'transparent'
    over!.style.opacity = String(b > a ? Math.max(0, Math.min(1, t - a)) : 0)
  }
}

/** a deck: the layer behind the slides, a move on every slide change */
export function runDeck(
  kind: FlyThroughKindModule,
  data: FlyThroughData,
  doc: Document = document,
) {
  const flyThroughBox = doc.querySelector<HTMLElement>('.artboard-stage')
  if (!flyThroughBox) return
  const slides = [...doc.querySelectorAll<HTMLElement>('.artboard-slide')]
  const placement = slidesOf(data.flyThrough)
  const flat = placement === 'flat'
  if (flat) kind = { ...kind, planes: () => [] }
  else if (placement === 'canvas') kind = canvasRuntime()?.(kind) ?? kind
  const track = flyThroughTrack(data.flyThrough, data.stops, data)
  const reduced = reducedMotion()
  const layer = kind.mount(
    layerHost(flyThroughBox, data.width, data.height),
    data.flyThrough,
    track,
    {
      width: data.width,
      height: data.height,
      mode: 'show',
      reduced,
      light: lightMode(),
      ...(data.assets ? { assets: data.assets } : {}),
    },
  )
  const fill = fillHost(flyThroughBox, data)
  // zoom reveal in the moving slides; at rest a slide is whole (11.3)
  const reveal = revealer(data, (i) => slides[i] ?? null)
  // the live layer draws: the slides' stills and fills step aside
  flyThroughBox.classList.add('gladoffice-fly-through-live')
  let at = Math.max(
    0,
    slides.findIndex((s) => s.classList.contains('is-current')),
  )
  layer.draw(at)
  fill?.(at)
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
    if (!flat) clear()
    const start = from >= 0 ? at : to
    at = to
    if (reduced || start === to) {
      layer.draw(to)
      fill?.(to)
      return
    }
    const controller = (abort = new AbortController())
    hold(
      playFlyThroughMove({
        track,
        kind,
        layer,
        from: start,
        to,
        reduced,
        signal: controller.signal,
        onPlanes(shots, t, view) {
          fill?.(t)
          if (flat) return
          reveal?.(t, view)
          for (const [i, s] of slides.entries()) {
            const shot = shots.find((p) => p.index === i)
            if (!shot) {
              s.style.removeProperty('display')
              continue
            }
            s.style.display = 'block'
            s.style.transform = shot.transform
            s.style.opacity = String(shot.opacity)
            s.style.zIndex = String(shot.z)
          }
        },
      }).then(() => {
        if (flat || abort !== controller) return
        clear()
        reveal?.(to, null)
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

/**
 * The scroll at which each section's stop is reached: its top, but the sections whose tops
 * the page cannot scroll to (the last ones, below the end of the scroll) are spread evenly
 * between the last top it can reach and the end, so the moves to them play over the page's
 * last screen instead of all at once at its very end (2.5)
 */
export function spreadTops(tops: readonly number[], max: number): number[] {
  const reach = tops.findIndex((top) => top > max)
  if (reach < 0) return [...tops]
  const from = reach > 0 ? tops[reach - 1]! : 0
  const tail = tops.length - reach
  return tops.map((top, i) => (i < reach ? top : from + ((max - from) * (i - reach + 1)) / tail))
}

/** Move the section's picture with its board while the section reserves its normal scroll space. */
function sitePlanes(sections: HTMLElement[], win: Window) {
  const placed = sections.map(({ style }) => {
    const { transform, transformOrigin, visibility, zIndex } = style
    return { style, own: { transform, transformOrigin, visibility, zIndex } }
  })
  let boxes: { top: number; left: number; scale: number }[]
  const clear = () => {
    for (const { style, own } of placed) Object.assign(style, own)
  }
  return {
    clear,
    measure() {
      clear()
      boxes = sections.map((section) => {
        const { top, left, width } = section.getBoundingClientRect()
        return {
          top: top + win.scrollY,
          left,
          scale: section.offsetWidth ? width / section.offsetWidth || 1 : 1,
        }
      })
      return boxes.map(({ top }) => top)
    },
    draw(shots: PlaneShot[]) {
      const scroll = win.scrollY
      for (const [i, { style, own }] of placed.entries()) {
        const shot = shots.find(({ index }) => index === i)
        style.visibility = shot ? own.visibility : 'hidden'
        if (!shot) continue
        const { top, left, scale } = boxes[i]!
        const k = 1 / scale
        style.transformOrigin = `${(win.innerWidth / 2 - left) * k}px ${(win.innerHeight / 2) * k}px`
        style.transform = `translateY(${(scroll - top) * k}px) scale3d(${k},${k},${k}) ${shot.transform} scale3d(${scale},${scale},${scale})${own.transform && own.transform !== 'none' ? ` ${own.transform}` : ''}`
        style.zIndex = String(shot.z)
      }
    },
  }
}

export function runSite(
  kind: FlyThroughKindModule,
  data: FlyThroughData,
  doc: Document = document,
  linked?: ScrollLinked,
  root: Document | HTMLElement = doc,
  /** road and space runtimes: the sections laid out as scene boards (2.5, `./boards`) */
  boardsOf?: (sections: readonly HTMLElement[], win: Window) => SiteBoards,
): FlyThroughLayer | null | undefined {
  return runSitePage(kind, data, doc, linked, root, sitePlanes, boardsOf)
}

/** a website page: a sticky backdrop the viewport's size, the camera on the scroll */
export function runSitePage(
  kind: FlyThroughKindModule,
  data: FlyThroughData,
  doc: Document,
  linked: ScrollLinked | undefined,
  /** a single file's page root holding this fly-through's backdrop and sections */
  root: Document | HTMLElement,
  placeSections?: typeof sitePlanes,
  /** road and space runtimes: the sections laid out as scene boards (2.5, `./boards`) */
  boardsOf?: (sections: readonly HTMLElement[], win: Window) => SiteBoards,
): FlyThroughLayer | null | undefined {
  const stack = slidesOf(data.flyThrough) === 'canvas' ? canvasRuntime() : undefined
  if (stack) kind = stack(kind)
  const backdrop = root.querySelector<HTMLElement>('.gladoffice-fly-through-backdrop')
  const sections = data.stops
    .map((s) => root.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(s.id)}"]`))
    .filter((el): el is HTMLElement => !!el)
  if (!backdrop || !sections.length) return
  const still = backdrop.querySelector<HTMLImageElement>('img')
  const win = doc.defaultView!
  // On a 2D canvas the sections ride the canvas's boards (14.5). In a road or space scene
  // they are the world's boards (2.5); with normal transitions they stay in flow (14.4).
  const layout = stack ? placeSections?.(sections, win) : undefined
  const boards =
    !layout && boardsOf && slidesOf(data.flyThrough) === 'scene' ? boardsOf(sections, win) : null
  let tops: number[] = []
  let ends: number[] = []
  let max = 0
  const measure = () => {
    boards?.unlay()
    const positions =
      layout?.measure() ?? sections.map((el) => el.getBoundingClientRect().top + win.scrollY)
    max = doc.documentElement.scrollHeight - win.innerHeight
    tops = spreadTops(positions, max)
    ends = boards ? boards.ends(tops, max) : tops
  }
  measure()
  const frame = () => ({ width: win.innerWidth, height: win.innerHeight })
  let track: Track = flyThroughTrack(data.flyThrough, data.stops, frame())
  // section stills, cut as each section's top passes the middle of the viewport: reduced
  // motion, and a kind that draws no live layer on phones (2.5, Phones)
  const cut = () => {
    const middle = win.scrollY + win.innerHeight / 2
    let i = 0
    while (i + 1 < tops.length && tops[i + 1]! <= middle) i++
    const src = data.stills?.[i]
    if (still && src && still.getAttribute('src') !== src) still.src = src
  }
  const stillsOnly = () =>
    reducedMotion() ||
    (!!kind.stillsOnPhone && typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches)
  let layer: FlyThroughLayer | null = null
  let host: HTMLElement | null = null
  const light = lightMode()
  /** the live layer where it plays, the stills where it does not (switched on resize) */
  const choose = () => {
    if (stillsOnly()) {
      layer?.destroy()
      host?.remove()
      layer = host = null
      layout?.clear()
      if (still) still.style.visibility = ''
      return cut()
    }
    if (layer) return
    host = layerHost(backdrop, ...size(frame()))
    layer = kind.mount(host, data.flyThrough, track, {
      ...frame(),
      mode: 'show',
      reduced: false,
      light,
      ...(data.assets ? { assets: data.assets } : {}),
      design: {
        width: data.width,
        height: data.height,
        responsive: !!root.querySelector('.artboard-frame[data-responsive]'),
      },
    })
    linked?.(host, track, tops, max, light)
    if (still) still.style.visibility = 'hidden'
  }
  let lastScroll = -1
  let movedAt = 0
  let queued = false
  // zoom reveal with the scroll; reduced motion and stills show it whole (11.3)
  const reveal = revealer(data, () => root)
  const draw = () => {
    queued = false
    if (!layer) {
      reveal?.(0, null)
      boards?.unlay()
      return cut()
    }
    const scroll = win.scrollY
    if (scroll !== lastScroll) movedAt = performance.now()
    lastScroll = scroll
    const moving = performance.now() - movedAt < 150
    const t = scrollT(track, scroll, tops, ends)
    // the page's code elements read the position on the path, 0–1 (code-layer.md, 7)
    const last = Math.min(tops.length, track.stops.length) - 1
    ;(win as { gladofficeFlight?: number }).gladofficeFlight = last > 0 ? t / last : 0
    layer.draw(t, moving)
    if (layout) layout.draw(kind.planes(track, t))
    boards?.lay(kind.planes(track, t), scroll)
    reveal?.(t, kind.planeTrack?.(track) ?? track)
    // once more after the scroll stops, so the hero stands
    if (moving) request()
  }
  const request = () => {
    if (!queued) {
      queued = true
      win.requestAnimationFrame(draw)
    }
  }
  win.addEventListener('scroll', request, { passive: true })
  const resize = () => {
    measure()
    const f = frame()
    track = flyThroughTrack(data.flyThrough, data.stops, f)
    choose()
    if (layer && host) {
      host.style.width = `${f.width}px`
      host.style.height = `${f.height}px`
      layer.resize(f.width, f.height)
      layer.update(data.flyThrough, track)
      linked?.(host, track, tops, max, light)
    }
    request()
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(doc.body)
  else win.addEventListener('resize', resize)
  choose()
  request()
  return layer
}

const size = (f: { width: number; height: number }) => [f.width, f.height] as const

/**
 * Start the page's fly-throughs of kind `name` (each runtime runs its own kind's; without a name,
 * every fly-through), once the page has loaded
 */
export function startFlyThrough(
  kind: FlyThroughKindModule,
  linked?: ScrollLinked,
  name?: FlyThroughRuntime,
  doc: Document = document,
  boardsOf?: (sections: readonly HTMLElement[], win: Window) => SiteBoards,
): void {
  const blocks = readFlyThroughBlocks(doc)
  for (const { data } of blocks) useThemes(data.themes)
  for (const { data, root } of blocks) {
    if (name && flyThroughRuntime(data.flyThrough) !== name) continue
    if (data.host === 'deck') runDeck(kind, data, doc)
    else runSite(kind, data, doc, linked, root, boardsOf)
  }
}
