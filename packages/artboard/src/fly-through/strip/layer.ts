// SPDX-License-Identifier: Apache-2.0
// The platformer's layer in a frame (docs/spec/fly-through.md, 2.2 and 3.1), DOM: one SVG
// per parallax layer (sky, far, mid, near with the ground, items and hero, front), laid out
// once per edit; each draw only moves the layers, the hero and the coins.
import type { FlyThroughFrame, FlyThroughLayer } from '../kind'
import type { FlyThrough, StripFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { backMarkup, heroAttrs, layerContent, popTransform, StripIds } from './render'
import { backMatrix, layerShift, stripScene, stripShot, type Piece, type StripScene } from './world'
import { worldAt } from '../driver'
import { bindLayers } from '../layers/dom'
import { trustedHtml } from '@gladoffice/platform/trusted-types'

const SVG = 'http://www.w3.org/2000/svg'
const LAYERS = ['far', 'mid', 'near', 'front'] as const
/** light mode: the hero's picture changes at most 12 times a second */
const LIGHT_FRAME_MS = 1000 / 12

let mounted = 0

export function mountStrip(
  host: HTMLElement,
  flyThrough: StripFlyThrough,
  track: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const prefix = `gs${++mounted}-`
  const root = doc.createElement('div')
  root.dataset.flyThroughStrip = ''
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
  const svg = () => {
    const el = doc.createElementNS(SVG, 'svg')
    el.setAttribute('preserveAspectRatio', 'xMidYMid slice')
    el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:hidden'
    root.append(el)
    return el
  }
  const defs = svg()
  defs.style.cssText = 'position:absolute;width:0;height:0'
  const back = svg()
  const layers = Object.fromEntries(LAYERS.map((name) => [name, svg()])) as Record<
    (typeof LAYERS)[number],
    SVGSVGElement
  >
  const front = svg()
  host.append(root)

  let scene: StripScene
  let groups: Record<string, SVGGElement> = {}
  let backLayers: ReturnType<typeof bindLayers> | null = null
  let hero: SVGImageElement | null = null
  let coins: { el: SVGGElement; piece: Piece }[] = []
  let lastT: number | null = null
  let lastHeroAt = -Infinity

  const build = (next: StripFlyThrough, nextTrack: Track) => {
    scene = stripScene(next, nextTrack)
    const ids = new StripIds(prefix)
    const box = `0 0 ${scene.W} ${scene.H}`
    for (const [el, inFront] of [
      [back, false],
      [front, true],
    ] as const) {
      el.setAttribute('viewBox', box)
      el.innerHTML = trustedHtml(backMarkup(scene, ids, 0, inFront, frame.light))
    }
    const track = nextTrack
    backLayers = bindLayers(root, scene.back, (p, t) =>
      backMatrix(p.depth, worldAt(track, t), frame.light),
    )
    groups = {}
    for (const name of LAYERS) {
      const el = layers[name]
      el.setAttribute('viewBox', box)
      el.innerHTML = trustedHtml(
        `<g data-layer="${name}">${layerContent(scene, name, ids)}${name === 'near' ? '<image data-hero="" preserveAspectRatio="none"/>' : ''}</g>`,
      )
      groups[name] = el.firstElementChild as SVGGElement
    }
    defs.innerHTML = trustedHtml(`<defs>${ids.defs()}</defs>`)
    hero = layers.near.querySelector('[data-hero]')
    const byId = new Map(scene.layers.near.filter((p) => p.coin).map((p) => [p.coin!, p]))
    coins = [...layers.near.querySelectorAll<SVGGElement>('[data-coin]')].map((el) => ({
      el,
      piece: byId.get(el.dataset.coin!)!,
    }))
  }

  const draw = (raw: number, moving = false) => {
    // reduced motion: the stops only, the hero standing
    const t = frame.reduced ? Math.round(raw) : raw
    const dir = !moving || frame.reduced || lastT === null || t === lastT ? 0 : t > lastT ? 1 : -1
    lastT = t
    const shot = stripShot(scene, t, dir)
    backLayers?.draw(t)
    for (const name of LAYERS)
      groups[name]!.setAttribute(
        'transform',
        `translate(${layerShift(name, shot.camX, frame.light)} 0)`,
      )
    for (const { el, piece } of coins) {
      const pop = shot.coins[piece.coin!]!
      el.setAttribute('transform', popTransform(piece, pop))
      el.setAttribute('opacity', String(pop.opacity))
    }
    if (!hero) return
    if (!shot.hero) return void hero.removeAttribute('href')
    const now = typeof performance === 'undefined' ? 0 : performance.now()
    const fresh = !frame.light || !moving || now - lastHeroAt >= LIGHT_FRAME_MS
    const attrs = heroAttrs(shot.hero)
    for (const name of ['x', 'y', 'width', 'height', 'transform', 'style'])
      if (attrs[name] !== undefined) hero.setAttribute(name, attrs[name])
      else hero.removeAttribute(name)
    if (fresh) {
      hero.setAttribute('href', attrs.href!)
      lastHeroAt = now
    }
  }

  build(flyThrough, track)
  draw(0)
  return {
    ready: Promise.resolve(),
    draw,
    resize() {
      // the SVGs scale with the host; the world is laid out in the track's frame
    },
    update(next: FlyThrough, nextTrack: Track) {
      if (next.kind !== 'strip') return
      build(next, nextTrack)
      draw(lastT ?? 0)
    },
    destroy: () => root.remove(),
  }
}
