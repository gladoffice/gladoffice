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
import { onFlyThroughFaces, type FlyThroughFaces } from '../faces'
import { CANVAS_DEFAULTS, cameraAt, canvasTransform, rememberCanvas } from './camera'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { layersPart, type LayersPart } from '../layers/hook'
import type { PlacedLayer } from '../layers/place'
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

let mounted = 0

export function mountCanvas(
  host: HTMLElement,
  flyThrough: FlyThrough,
  track: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const root = doc.createElement('div')
  root.className = 'gladoffice-canvas'
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
  host.append(root)
  let canvas = asCanvas(flyThrough)
  let current = track
  let nodes: { box: CanvasNode; el: HTMLElement }[] = []
  let faces: FlyThroughFaces | null = null
  let lastT = 0
  let back: SVGSVGElement | null = null
  let boxes: SVGSVGElement[] = []
  let layers: { draw(t: number): void } | null = null

  /** the background layers: one SVG behind the cards, one over the decorations (12.3) */
  const layerSvg = (
    part: LayersPart,
    placed: PlacedLayer[],
    ids: InstanceType<LayersPart['StripIds']>,
    front: boolean,
  ) => {
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', `0 0 ${current.width} ${current.height}`)
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible'
    const ident = placed.map(() => part.IDENTITY)
    svg.innerHTML = trustedHtml(part.layersMarkup(placed, ident, ids, current.height, front))
    return svg
  }

  const build = () => {
    rememberCanvas(current, canvas)
    root.replaceChildren()
    root.style.background = canvas.plane ?? CANVAS_DEFAULTS.plane
    // the layers' code is there only for a fly-through with layers (12.3, the hook)
    const part = layersPart()
    const placed = part
      ? part.canvasLayers(canvas, current, (t) => cameraAt(canvas, current, t))
      : []
    const ids = part && new part.StripIds(`gcl${++mounted}-`)
    back = part && ids && placed.some((p) => !p.front) ? layerSvg(part, placed, ids, false) : null
    const front =
      part && ids && placed.some((p) => p.front) ? layerSvg(part, placed, ids, true) : null
    if (back) root.append(back)
    const cam0 = cameraAt(canvas, current, 0)
    const light = frame.light
    const track = current
    const flyThrough = canvas
    layers =
      part && placed.length
        ? part.bindLayers(root, placed, (p, t) =>
            light
              ? part.IDENTITY
              : part.canvasLayerMatrix(cameraAt(flyThrough, track, t), cam0, p.depth, track),
          )
        : null
    boxes = [back, front].filter((el): el is SVGSVGElement => !!el)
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
    if (front) root.append(front)
    if (ids && placed.length) {
      // the pictures' symbols, once for both
      const defs = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      defs.style.cssText = 'position:absolute;width:0;height:0'
      defs.innerHTML = trustedHtml(`<defs>${ids.defs()}</defs>`)
      root.append(defs)
    }
    showFaces()
    draw(lastT)
  }

  /** the other boards' slides on their cards (edit mode, not light) */
  const showFaces = () => {
    if (frame.mode !== 'edit' || frame.light || !faces) return
    const asked = faces
    for (const { box, el } of nodes) {
      const i = box.card?.index
      if (i === undefined) continue
      void asked(i).then((url) => {
        if (!url || faces !== asked) return
        const img = doc.createElement('img')
        img.alt = ''
        img.src = url
        // a circle's slide is the frame inscribed in it
        const w = current.width * box.card!.scale
        const h = current.height * box.card!.scale
        img.style.cssText =
          box.card!.shape === 'circle'
            ? `position:absolute;left:${(box.width - w) / 2}px;top:${(box.height - h) / 2}px;width:${w}px;height:${h}px`
            : 'position:absolute;inset:0;width:100%;height:100%'
        el.replaceChildren(img)
        draw(lastT)
      })
    }
  }

  const draw = (t: number) => {
    lastT = frame.reduced ? Math.round(t) : t
    const cam = cameraAt(canvas, current, lastT, { light: frame.light })
    const at = Math.round(lastT)
    layers?.draw(lastT)
    const lean = boxes.length ? (layersPart()?.canvasLayerLean(cam) ?? '') : ''
    for (const box of boxes) box.style.transform = lean
    for (const { box, el } of nodes) {
      el.style.transform = canvasTransform(cam, box.node)
      // the current board's slide is the page itself: its picture steps aside
      const face = box.card && (el.firstElementChild as HTMLElement | null)
      if (face) face.style.visibility = box.card!.index === at ? 'hidden' : ''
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
  onFlyThroughFaces(layer, (next) => {
    faces = next
    build()
  })
  build()
  return layer
}
