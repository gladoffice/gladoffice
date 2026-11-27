// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas kind's live layer (docs/spec/slides-stage.md, 10.4): plain DOM, no canvas. The
 * plane's colour, each board's card and each decoration is a box laid out about the frame's
 * centre, moved by one CSS transform per draw. In edit mode the other boards' cards carry
 * their slides' pictures (the host's faces).
 */
import type { CanvasStage, Stage } from '../../types-stage'
import type { StageFrame, StageLayer } from '../kind'
import type { Track } from '../track'
import { onRoadFaces, type RoadFaces } from '../road/faces'
import { CANVAS_DEFAULTS, cameraAt, canvasTransform, rememberCanvas } from './camera'
import {
  artPrefix,
  canvasArt,
  canvasNodes,
  cardShadow,
  liftShadow,
  sizedSvg,
  type CanvasNode,
} from './paint'

const asCanvas = (stage: Stage): CanvasStage =>
  stage.kind === 'canvas' ? stage : { kind: 'canvas' }

export function mountCanvas(
  host: HTMLElement,
  stage: Stage,
  track: Track,
  frame: StageFrame,
): StageLayer {
  const doc = host.ownerDocument
  const root = doc.createElement('div')
  root.className = 'gladoffice-canvas'
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
  host.append(root)
  let canvas = asCanvas(stage)
  let current = track
  let nodes: { box: CanvasNode; el: HTMLElement }[] = []
  let faces: RoadFaces | null = null
  let lastT = 0

  const build = () => {
    rememberCanvas(current, canvas)
    root.replaceChildren()
    root.style.background = canvas.plane ?? CANVAS_DEFAULTS.plane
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
        el.innerHTML = sizedSvg(canvasArt()?.svg(d, artPrefix(d)) ?? '', box.width, box.height)
        el.dataset.decoration = d.element.id
      }
      root.append(el)
      return { box, el }
    })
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
        img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
        el.replaceChildren(img)
        draw(lastT)
      })
    }
  }

  const draw = (t: number) => {
    lastT = frame.reduced ? Math.round(t) : t
    const cam = cameraAt(canvas, current, lastT, { light: frame.light })
    const at = Math.round(lastT)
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

  const layer: StageLayer = {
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
  onRoadFaces(layer, (next) => {
    faces = next
    build()
  })
  build()
  return layer
}
