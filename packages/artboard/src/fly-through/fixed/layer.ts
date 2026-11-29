// SPDX-License-Identifier: Apache-2.0
/**
 * The fixed camera's live layer (docs/spec/fly-through.md, 13.4): plain DOM, no canvas. The
 * backdrop's colour, then each object a box holding its looks; a draw sets each box's place,
 * turn and opacity and each look's share.
 */
import type { FixedFlyThrough, FlyThrough, FlyThroughBackLayer } from '../../types-fly-through'
import type { FlyThroughFrame, FlyThroughLayer } from '../kind'
import type { Track } from '../track'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { sizedSvg } from '../canvas/paint'
import { layersPart, type LayersPart } from '../layers/hook'
import { fixedBackdropCss, fixedBox, fixedPlace, lookSvg } from './paint'
import { lookOpacities, objectAt, objectLooks } from './scene'

const asFixed = (flyThrough: FlyThrough): FixedFlyThrough =>
  flyThrough.kind === 'fixed' ? flyThrough : { kind: 'fixed' }

export function mountFixed(
  host: HTMLElement,
  flyThrough: FlyThrough,
  track: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const root = doc.createElement('div')
  root.className = 'gladoffice-fixed'
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
  host.append(root)
  let scene = asFixed(flyThrough)
  let current = track
  let size = { width: frame.width, height: frame.height }
  let nodes: { box: HTMLElement; looks: Map<string, HTMLElement> }[] = []
  let lastT = 0

  // the background layers stand (the camera never moves), the back ones under the objects and
  // the front ones over them; a drifting layer slides on its own clock (13.4)
  let drifting: { group: SVGGElement; layer: FlyThroughBackLayer; period: number }[] = []
  const started = performance.now()
  let part: LayersPart | null = null
  const drift = () => {
    const seconds = frame.reduced ? 0 : (performance.now() - started) / 1000
    for (const { group, layer, period } of drifting)
      group.setAttribute(
        'transform',
        `matrix(${part!.driftMatrix(layer, seconds, current, period).join(' ')})`,
      )
  }
  let ticking = 0
  const tick = () => {
    drift()
    ticking = requestAnimationFrame(tick)
  }

  const build = () => {
    root.replaceChildren()
    root.style.background = fixedBackdropCss(scene)
    // the layers' code is there only for a fly-through with layers (12.3, the hook)
    part = layersPart()
    const layers = (part && scene.layers) || []
    const placed = part && layers.length ? part.standingLayers(scene, current) : []
    const backs = part && placed.length ? [part.layerBox(doc), part.layerBox(doc)] : []
    if (backs.length)
      part!.fillLayerBoxes(
        backs,
        [placed.filter((p) => !p.front), placed.filter((p) => p.front)],
        current,
      )
    // a layer slides by its drift on its own period; one with no period stands (12.2)
    drifting = [
      ...backs.flatMap((b) => [...b.querySelectorAll<SVGGElement>('[data-back-layer]')]),
    ].flatMap((group) => {
      const index = Number(group.dataset.backLayer)
      const period = placed.find((p) => p.index === index)?.period
      return period ? [{ group, layer: layers[index]!, period }] : []
    })
    if (backs[0]) root.append(backs[0])
    nodes = (scene.objects ?? []).map((object) => {
      const box = doc.createElement('div')
      box.dataset.fixedObject = object.element.id
      box.style.cssText = 'position:absolute;transform-origin:50% 50%'
      const looks = new Map<string, HTMLElement>()
      for (const look of objectLooks(object)) {
        const el = doc.createElement('div')
        el.dataset.look = look.key
        el.style.cssText = 'position:absolute;inset:0'
        // pageToSvg's markup, as a canvas decoration's (docs/spec/fly-through.md, 10.4)
        el.innerHTML = trustedHtml(sizedSvg(lookSvg(look), look.element.width, look.element.height))
        const svg = el.firstElementChild as HTMLElement | null
        if (svg) svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
        box.append(el)
        looks.set(look.key, el)
      }
      if (object.element.hidden) box.style.display = 'none'
      root.append(box)
      return { box, looks }
    })
    if (backs[1]) root.append(backs[1])
    cancelAnimationFrame(ticking)
    drift()
    if (drifting.length && frame.mode === 'show' && !frame.reduced) tick()
    draw(lastT, false, lastJump)
  }

  // a direct jump (11.1) draws on its jump view of the track
  let lastJump: Track | undefined
  const draw = (t: number, _moving?: boolean, jump?: Track) => {
    lastT = frame.reduced ? Math.round(t) : t
    lastJump = jump
    const view = jump ?? current
    const place = fixedPlace(current, size)
    for (const [i, object] of (scene.objects ?? []).entries()) {
      const node = nodes[i]
      if (!node || object.element.hidden) continue
      const at = objectAt(object, view, lastT)
      const b = fixedBox(at.element, place)
      const s = node.box.style
      s.left = `${b.left}px`
      s.top = `${b.top}px`
      s.width = `${b.width}px`
      s.height = `${b.height}px`
      s.transform = at.element.rotation ? `rotate(${at.element.rotation}deg)` : ''
      s.opacity = String(Math.max(0, Math.min(1, at.element.opacity)))
      // the looks in the box's order, each over the ones before it: their blend by weight
      const weight = new Map(at.looks.map((l) => [l.look.key, l.weight]))
      const looks = [...node.looks.values()]
      const opacities = lookOpacities([...node.looks.keys()].map((k) => weight.get(k) ?? 0))
      for (const [k, el] of looks.entries()) {
        const o = opacities[k]!
        el.style.display = o > 0 ? '' : 'none'
        el.style.opacity = o < 1 ? String(o) : ''
      }
    }
  }

  const layer: FlyThroughLayer = {
    ready: Promise.resolve(),
    draw,
    resize(width, height) {
      size = { width, height }
      draw(lastT, false, lastJump)
    },
    update(next, nextTrack) {
      scene = asFixed(next)
      current = nextTrack
      lastJump = undefined
      build()
    },
    destroy() {
      cancelAnimationFrame(ticking)
      root.remove()
    },
  }
  build()
  return layer
}
