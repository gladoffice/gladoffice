// SPDX-License-Identifier: Apache-2.0
// Runs a drawing's own scripts on a clock of ours and writes down what they do to it
// (docs/spec/svg-record.md). Only the content page `svg-record` loads this module, as
// `gladofficeRecord`, in its inner frame behind the guard; never the app.
import { mulberry32 } from '@gladoffice/artboard/animation/random'
import { parseColor } from '@gladoffice/ui/color'
import {
  type Added,
  frameMs,
  LAYER_KEY,
  type Loss,
  MAX_ADDED,
  MAX_VALUES,
  type NextSample,
  NO_COLOR,
  PATIENCE,
  RECORDED,
  RECORD_FRAMES,
  type Recorded,
  type Recording,
  type Sample,
  unseen,
} from './protocol'

/** what `Date.now()` says at the clock's 0: 2000-01-01T00:00:00Z, as a code element's */
const EPOCH = 946_684_800_000
/** the most timers one frame runs: one that starts another at 0 ms never ends */
const MAX_CALLS = 1000

const LAYERS = 'g,rect,circle,ellipse,line,polyline,polygon,path,text,image,use'
/** the attributes a sample or the added markup holds */
const KEPT_ATTRIBUTE =
  /^(id|class|style|transform|d|points|[xy][12]?|c[xy]|r[xy]?|width|height|opacity|(fill|stroke)(-opacity)?|stroke-(width|dashoffset|dasharray)|display|visibility|data-.*|aria-.*)$/
const INPUT = /^(pointer|mouse|touch|key|click|dblclick|wheel|scroll|drag|focus|contextmenu)/

const realNow = performance.now.bind(performance)
const { port1, port2 } = new MessageChannel()
/** Lets promises run. Not a timer: those are the script's own by then. */
const turn = () =>
  new Promise<void>((resolve) => {
    port1.onmessage = () => resolve()
    port2.postMessage(0)
  })

/** Our clock in place of the page's; the function it returns runs what is due up to a time. */
function installClock(lost: (loss: Loss) => void): (time: number) => Promise<void> {
  let now = 0
  let next = 0
  const timers = new Map<number, { due: number; every: number; call: () => void }>()
  let frames = new Map<number, FrameRequestCallback>()
  const guarded = (call: () => void) => {
    try {
      call()
    } catch {
      lost('error')
    }
  }
  const timer =
    (repeats: boolean) =>
    (handler: unknown, delay = 0, ...args: unknown[]) => {
      // a string would need eval, which the page's policy refuses
      if (typeof handler !== 'function') return 0
      const wait = Math.max(repeats ? 1 : 0, Number(delay) || 0)
      const call = () => handler(...args)
      timers.set(++next, { due: now + wait, every: repeats ? wait : 0, call })
      return next
    }
  const cancel = (id: number) => void (timers.delete(id), frames.delete(id))
  const random = mulberry32(1)
  const RealDate = Date
  Object.assign(globalThis, {
    setTimeout: timer(false),
    setInterval: timer(true),
    clearTimeout: cancel,
    clearInterval: cancel,
    requestAnimationFrame: (callback: FrameRequestCallback) => (frames.set(++next, callback), next),
    cancelAnimationFrame: cancel,
    Date: class extends RealDate {
      constructor(...args: [number]) {
        super(...(args.length > 0 ? args : ([EPOCH + now] as [number])))
      }
      static override now = () => EPOCH + now
    },
  })
  Object.defineProperty(performance, 'now', { configurable: true, value: () => now })
  Math.random = () => {
    lost('random')
    return random()
  }
  return async (time) => {
    for (let calls = 0; calls < MAX_CALLS; calls += 1) {
      let first: number | null = null
      for (const [id, { due }] of timers)
        if (due <= time && (first === null || due < timers.get(first)!.due)) first = id
      if (first === null) break
      const entry = timers.get(first)!
      now = Math.max(now, entry.due)
      if (entry.every) entry.due += entry.every
      else timers.delete(first)
      guarded(entry.call)
      // what awaited this timer goes on at its time, not at the frame's
      await turn()
    }
    now = time
    const due = frames
    frames = new Map()
    for (const callback of due.values()) guarded(() => callback(now))
    await turn()
  }
}

const lengthOf = (element: Element, name: string): number =>
  (element as unknown as Record<string, SVGAnimatedLength | undefined>)[name]?.animVal?.value ?? 0

/** Where the element's own attributes put it, which the import moves into the transform. */
function placeOf(element: SVGGraphicsElement): [number, number] {
  const tag = element.localName
  if (tag === 'text') {
    const { x, y } = element as SVGTextElement
    const first = ({ animVal: list }: SVGAnimatedLengthList) =>
      list.numberOfItems > 0 ? list.getItem(0).value : 0
    return [first(x), first(y)]
  }
  const names = { circle: ['cx', 'cy'], ellipse: ['cx', 'cy'], line: ['x1', 'y1'] }[tag]
  const [x, y] = names ?? ['x', 'y']
  return [lengthOf(element, x!), lengthOf(element, y!)]
}

/** The outline from that place, with the same commands at any size. */
function outlineOf(element: Element): string {
  const length = (name: string) => lengthOf(element, name)
  switch (element.localName) {
    case 'path':
      return element.getAttribute('d') ?? ''
    case 'line':
      return `M0 0L${length('x2') - length('x1')} ${length('y2') - length('y1')}`
    case 'polygon':
    case 'polyline': {
      const points = Array.from((element as SVGPolygonElement).points, ({ x, y }) => `${x} ${y}`)
      if (points.length === 0) return ''
      return `M${points.join('L')}${element.localName === 'polygon' ? 'Z' : ''}`
    }
    case 'circle':
    case 'ellipse': {
      const rx = length('rx') || length('r')
      const ry = length('ry') || rx
      return `M${rx} 0A${rx} ${ry} 0 0 1 ${-rx} 0A${rx} ${ry} 0 0 1 ${rx} 0Z`
    }
    case 'rect':
    case 'image': {
      const [w, h] = [length('width'), length('height')]
      const rx = Math.min(length('rx') || length('ry'), w / 2)
      const ry = Math.min(length('ry') || rx, h / 2)
      if (!rx) return `M0 0L${w} 0L${w} ${h}L0 ${h}Z`
      const corner = (x: number, y: number) => `A${rx} ${ry} 0 0 1 ${x} ${y}`
      return (
        `M${rx} 0L${w - rx} 0${corner(w, ry)}L${w} ${h - ry}${corner(w - rx, h)}` +
        `L${rx} ${h}${corner(0, h - ry)}L0 ${ry}${corner(rx, 0)}Z`
      )
    }
    default:
      return ''
  }
}

function matrixOf(element: SVGGraphicsElement): DOMMatrix {
  const outer = (element.parentElement as unknown as SVGGraphicsElement).getScreenCTM()
  const inner = element.getScreenCTM()
  // a parent scaled to nothing has no inverse, and Firefox gives none for what is not drawn
  if (outer && inner && Math.abs(outer.a * outer.d - outer.b * outer.c) > 1e-9)
    return DOMMatrix.fromMatrix(outer).inverse().multiply(inner)
  return Array.from(element.transform.baseVal).reduce(
    (all, { matrix }) => all.multiply(matrix),
    new DOMMatrix(),
  )
}

function paintOf(paint: string, opacity: string): number[] {
  if (paint === 'none') return [0, 0, 0, 0]
  const color = parseColor(paint)
  return color ? [color.r, color.g, color.b, color.a * numberOf(opacity, 1)] : [0, 0, 0, NO_COLOR]
}

const numberOf = (value: string, otherwise = 0) => {
  const number = parseFloat(value)
  return Number.isFinite(number) ? number : otherwise
}

function sampleOf(element: SVGGraphicsElement): Sample {
  const style = getComputedStyle(element)
  const { a, b, c, d, e, f } = matrixOf(element).translate(...placeOf(element))
  const hidden =
    style.display === 'none' || (element.localName !== 'g' && style.visibility !== 'visible')
  return {
    n: [
      ...[a, b, c, d, e, f].map((value) => Math.round(value * 1e6) / 1e6),
      hidden ? 0 : numberOf(style.opacity, 1),
      numberOf(style.strokeWidth, 1),
      numberOf(style.strokeDashoffset),
      ...paintOf(style.fill, style.fillOpacity),
      ...paintOf(style.stroke, style.strokeOpacity),
    ],
    dash: style.strokeDasharray,
    d: outlineOf(element),
  }
}

const same = (a: NextSample, b: NextSample) =>
  a.d === b.d && a.dash === b.dash && a.n.every((value, index) => value === b.n[index])

interface Watched extends Recorded {
  element: SVGGraphicsElement
  last: Sample
}

const keyOf = (element: Element | null) => element?.getAttribute(LAYER_KEY) ?? null

/** Shows the drawing, runs its scripts for `RECORD_FRAMES` frames and samples each. */
async function record(drawing: SVGSVGElement): Promise<Recording> {
  const losses = new Set<Loss>()
  const lost = (loss: Loss) => void losses.add(loss)
  const root = document.importNode(drawing, true)
  // put in with the drawing they would run before it is measured
  const scripts = Array.from(root.querySelectorAll('script'), (script) => {
    const place = document.createComment('')
    script.replaceWith(place)
    return { script, place }
  })
  document.body.replaceChildren(root)
  root.pauseAnimations()

  const watched: Watched[] = []
  const added: Added[] = []
  const known = new WeakSet<Node>([root])
  for (const element of root.querySelectorAll<SVGGraphicsElement>('*')) {
    known.add(element)
    const key = keyOf(element)
    if (!key) continue
    const base = sampleOf(element)
    watched.push({ key, element, base, last: base, samples: [] })
  }

  let prefix = 'added-'
  while (watched.some(({ key }) => key.startsWith(prefix))) prefix = `_${prefix}`
  let count = 0
  const findAdded = (frame: number) => {
    const fresh = new Set<Element>()
    const tops: Array<Omit<Added, 'markup'> & { element: Element }> = []
    for (const element of root.querySelectorAll<SVGGraphicsElement>(LAYERS)) {
      if (known.has(element)) continue
      known.add(element)
      const parent = element.parentElement as Element
      // inside a definition or a layer kept as markup: no layer of its own
      if (parent !== (root as Element) && !keyOf(parent)) continue
      if (++count > MAX_ADDED) {
        lost('many')
        continue
      }
      const key = `${prefix}${count}`
      if (!fresh.has(parent)) {
        // the ones added with it have no key yet: they go before the same one, in their order
        let next = element.nextElementSibling
        while (next && !keyOf(next)) next = next.nextElementSibling
        tops.push({ element, parent: keyOf(parent), before: keyOf(next) })
      }
      fresh.add(element)
      element.setAttribute(LAYER_KEY, key)
      const first = sampleOf(element)
      const before = Array.from({ length: frame }, (_, k) => (k ? 0 : unseen(first)))
      watched.push({
        key,
        element,
        base: null,
        last: frame ? unseen(first) : first,
        samples: before,
      })
    }
    for (const { element, parent, before } of tops)
      added.push({ markup: new XMLSerializer().serializeToString(element), parent, before })
  }

  // what is not known yet is taken whole, as markup, when it is first sampled
  const isKept = ({ type, target, attributeName, addedNodes }: MutationRecord) => {
    if (type === 'characterData') return !known.has(target.parentNode!)
    if (!known.has(target)) return true
    const layer = keyOf(target as Element)
    if (type === 'attributes') return !!layer && KEPT_ATTRIBUTE.test(attributeName!)
    return Array.from(addedNodes).every((node) =>
      node instanceof Element
        ? node.localName === 'script' || ((layer || target === root) && node.matches(LAYERS))
        : !node.textContent?.trim(),
    )
  }
  new MutationObserver((changes) => {
    if (!changes.every(isKept)) lost('other')
  }).observe(root, { attributes: true, childList: true, characterData: true, subtree: true })

  const listen = EventTarget.prototype.addEventListener
  EventTarget.prototype.addEventListener = function (type: string, ...rest) {
    if (INPUT.test(type)) lost('pointer')
    return listen.call(this, type, ...(rest as [EventListener]))
  }
  listen.call(globalThis, 'error', () => lost('error'))

  const runUntil = installClock(lost)
  // a file opened alone has the drawing there
  Object.defineProperty(document, 'documentElement', { configurable: true, get: () => root })
  for (const { script, place } of scripts) place.replaceWith(script)
  await turn()
  document.dispatchEvent(new Event('DOMContentLoaded'))
  for (const target of [root, globalThis]) target.dispatchEvent(new Event('load'))

  const births = new Map<Animation, number>()
  const start = realNow()
  let values = 0
  for (let frame = 0; frame < RECORD_FRAMES && realNow() - start < PATIENCE; frame += 1) {
    const time = frameMs(frame)
    await runUntil(time)
    root.setCurrentTime(time / 1000)
    // what the script starts with element.animate(), or as a transition
    for (const animation of document.getAnimations()) {
      if (!births.has(animation)) births.set(animation, time)
      if (animation.playState === 'finished') continue
      const age = time - births.get(animation)!
      animation.pause()
      if (age >= Number(animation.effect?.getComputedTiming().endTime ?? 0)) animation.finish()
      else animation.currentTime = age
    }
    findAdded(frame)
    for (const entry of watched) {
      const now = root.contains(entry.element) ? sampleOf(entry.element) : unseen(entry.last)
      if (entry.samples.length > 0 && same(now, entry.last)) entry.samples.push(0)
      else {
        const d = entry.samples.length > 0 && now.d === entry.last.d ? null : now.d
        entry.samples.push({ ...now, d })
        values += now.n.length + (d?.length ?? 0)
      }
      entry.last = now
    }
    if (values > MAX_VALUES) throw new Error('too much motion')
  }
  return {
    elements: watched
      .filter(({ base, samples }) => !base || samples.some((now) => now !== 0 && !same(now, base)))
      .map(({ key, base, samples }) => ({ key, base, samples })),
    added,
    losses: [...losses],
  }
}

/** Records the drawing in the page's `<template>` and tells the page around this frame. */
export async function answerParent(): Promise<void> {
  const answer = (message: object) => parent.postMessage({ type: RECORDED, ...message }, '*')
  try {
    const drawing = document.querySelector('template')?.content.querySelector('svg')
    if (!drawing) throw new Error('no drawing')
    answer({ recording: await record(drawing) })
  } catch (error) {
    answer({ error: String(error) })
  }
}
