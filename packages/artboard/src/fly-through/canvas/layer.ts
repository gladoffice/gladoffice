// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas kind's live layer (docs/spec/fly-through.md, 10.4): plain DOM, no canvas. The
 * plane's colour, each board's card and each decoration is a box laid out about the frame's
 * centre, moved by one CSS transform per draw. In edit mode the other boards' cards carry
 * their slides' pictures (the host's faces).
 */
import type { CanvasFlyThrough, FlyThrough } from '../../types-fly-through'
import type { FlyThroughFrame, FlyThroughLayer } from '../kind'
import type { Track } from '../track'
import { CANVAS_DEFAULTS, cameraAt, canvasTransform, rememberCanvas } from './camera'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { layersPart, type LayersPart } from '../layers/hook'
import {
  artPrefix,
  canvasArt,
  canvasNodes,
  cardShadow,
  liftShadow,
  sizedSvg,
  type CanvasNode,
} from './paint'

const asCanvas = (flyThrough: FlyThrough): CanvasFlyThrough =>
  flyThrough.kind === 'canvas' ? flyThrough : { kind: 'canvas' }

type CanvasLayerNode = { box: CanvasNode; el: HTMLElement }

/** Used by the editor's board pictures (10.4). The exported layer has none. */
export interface CanvasLayerFaces {
  register(layer: FlyThroughLayer, rebuild: () => void): void
  show(nodes: CanvasLayerNode[], track: Track, time: () => number): void
  draw(node: CanvasLayerNode, t: number): void
}

export function mountCanvas(
  host: HTMLElement,
  flyThrough: FlyThrough,
  track: Track,
  frame: FlyThroughFrame,
  faces?: CanvasLayerFaces,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const root = doc.createElement('div')
  root.className = 'gladoffice-canvas'
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
  host.append(root)
  let canvas = asCanvas(flyThrough)
  let current = track
  let nodes: CanvasLayerNode[] = []
  let lastT = 0
  let layers: ReturnType<LayersPart['canvasLayerDom']>

  const build = () => {
    rememberCanvas(current, canvas)
    root.replaceChildren()
    root.style.background = canvas.plane ?? CANVAS_DEFAULTS.plane
    const track = current
    const flyThrough = canvas
    layers = layersPart()?.canvasLayerDom(
      doc,
      canvas,
      track,
      (t) => cameraAt(flyThrough, track, t),
      frame.light,
    )
    if (layers?.back) root.append(layers.back)
    nodes = canvasNodes(canvas, current).map((box) => {
      const el = doc.createElement('div')
      el.style.cssText = `position:absolute;left:${(current.width - box.width) / 2}px;top:${(current.height - box.height) / 2}px;width:${box.width}px;height:${box.height}px;transform-origin:50% 50%`
      if (box.card) {
        el.style.background = box.card.fill
        el.style.borderRadius = `${box.card.radius}px`
        el.style.overflow = 'hidden'
        if (box.card.shadow && !frame.light) {
          const s = cardShadow((current.height / 1080) * box.card.scale)
          el.style.boxShadow = `0 ${s.dy}px ${s.blur}px rgba(0,0,0,.18)`
        }
        el.dataset.board = String(box.card.index)
      } else {
        const d = box.decoration!
        // pageToSvg's markup: every document value in it is escaped (art.ts; docs/spec/fly-through.md, 10.4)
        el.innerHTML = trustedHtml(
          sizedSvg(canvasArt()?.svg(d, artPrefix(d)) ?? '', box.width, box.height),
        )
        el.dataset.decoration = d.element.id
      }
      root.append(el)
      return { box, el }
    })
    if (layers?.front) root.append(layers.front)
    faces?.show(nodes, current, () => lastT)
    draw(lastT)
  }

  const draw = (t: number) => {
    lastT = frame.reduced ? Math.round(t) : t
    const cam = cameraAt(canvas, current, lastT, { light: frame.light })
    layers?.draw(lastT, cam)
    for (const node of nodes) {
      const { box, el } = node
      el.style.transform = canvasTransform(cam, box.node)
      faces?.draw(node, lastT)
      const shadow = box.decoration && liftShadow(cam, box.decoration.lift, frame.light)
      el.style.filter = shadow
        ? `drop-shadow(0 ${shadow.dy}px ${shadow.blur}px rgba(0,0,0,.28))`
        : ''
    }
  }

  const layer: FlyThroughLayer = {
    ready: Promise.resolve(),
    draw,
    resize(width, height) {
      frame = { ...frame, width, height }
    },
    update(next, nextTrack) {
      canvas = asCanvas(next)
      current = nextTrack
      build()
    },
    destroy() {
      root.remove()
    },
  }
  faces?.register(layer, build)
  build()
  return layer
}
