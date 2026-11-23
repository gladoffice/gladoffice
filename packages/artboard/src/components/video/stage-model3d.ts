// SPDX-License-Identifier: Apache-2.0
// The 3D clips on the preview stage (docs/spec/video.md, 12): each moving 3D model of the
// scene shown gets a clip of core's `./embed/clip` (three.js, imported only then), whose
// canvas lies over the poster and is drawn at the element's clock for the stage's time.
import type { ClipRequest, ModelClip } from '@gladoffice/scene3d-core/embed/clip'
import { glbBytes, modelMoves } from '../../model3d/moves'
import type { CanvasElement, Page } from '../../types'

/** the longest side of a clip on the stage, pixels */
const MAX_SIDE = 2048

type Open = (request: ClipRequest) => Promise<ModelClip>

const openClip: Open = async (request) =>
  (await import('@gladoffice/scene3d-core/embed/clip')).openModelClip(request)

/**
 * The page's elements of one type with the start of their clock: its time's start, else its
 * group's, else 0 (video.md, 12); groups included, hidden ones skipped. The 3D clips and the
 * light fields (video/stage-lightfield.ts) share it.
 */
export function clockedOf<T extends CanvasElement['type']>(
  els: readonly CanvasElement[],
  type: T,
  from = 0,
  out: { el: Extract<CanvasElement, { type: T }>; clock: number }[] = [],
) {
  for (const el of els) {
    if (el.hidden) continue
    const start = el.time?.start ?? from
    if (el.type === type) out.push({ el: el as Extract<CanvasElement, { type: T }>, clock: start })
    else if (el.type === 'group') clockedOf(el.children, type, start, out)
  }
  return out
}

/** the stage's node of element `id` under `root` (ids need no CSS escaping this way) */
export const elementNode = (root: HTMLElement, id: string): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>('[data-el-id]')].find(
    (n) => n.getAttribute('data-el-id') === id,
  ) ?? null

interface Entry {
  key: string
  moves: boolean
  clip: ModelClip | null
  /** the clip's canvas once it is on the stage */
  canvas: HTMLCanvasElement | null
  /** the seconds to draw once the clip is open */
  seconds: number
  node: HTMLElement | null
  closed: boolean
}

interface StageModels {
  /** draws every moving 3D model of `page` under `root` at `local` ms into the scene */
  sync(root: HTMLElement, page: Page, local: number, scale: number): void
  close(): void
}

/** The 3D clips of one stage scene; `open` is core's `openModelClip` (tests pass a fake). */
export function stageModels(open: Open = openClip): StageModels {
  const entries = new Map<string, Entry>()
  const drop = (id: string) => {
    const entry = entries.get(id)
    if (!entry) return
    entry.closed = true
    entry.clip?.dispose()
    entry.canvas?.remove()
    entries.delete(id)
  }
  /** the clip's canvas over the poster, drawn at the entry's seconds */
  const draw = (entry: Entry) => {
    if (!entry.clip || !entry.node) return
    const canvas = entry.clip.frame(entry.seconds) as HTMLCanvasElement
    entry.canvas = canvas
    if (canvas.parentElement !== entry.node) {
      canvas.setAttribute('data-model3d-clip', '')
      canvas.setAttribute('aria-hidden', 'true')
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      })
      entry.node.appendChild(canvas)
    }
  }

  return {
    sync(root, page, local, scale) {
      const seen = new Set<string>()
      const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
      for (const { el, clock } of clockedOf(page.elements, 'model3d')) {
        const w = Math.max(1, el.width * scale * ratio)
        const h = Math.max(1, el.height * scale * ratio)
        const down = Math.min(1, MAX_SIDE / Math.max(w, h))
        const width = Math.round(w * down)
        const height = Math.round(h * down)
        const key = JSON.stringify([el.camera, el.matrix, el.turn, width, height, el.src.length])
        let entry = entries.get(el.id)
        if (entry && entry.key !== key) {
          drop(el.id)
          entry = undefined
        }
        if (!entry) {
          const bytes = glbBytes(el.src)
          const glb = bytes && modelMoves(bytes, el.turn) ? bytes : null
          entry = {
            key,
            moves: !!glb,
            clip: null,
            canvas: null,
            seconds: 0,
            node: null,
            closed: false,
          }
          entries.set(el.id, entry)
          if (glb) {
            const opening = entry
            void open({
              glb,
              camera: el.camera,
              ...(el.matrix ? { matrix: el.matrix } : {}),
              ...(el.turn ? { turn: el.turn } : {}),
              width,
              height,
            })
              .then((clip) => {
                if (opening.closed) return clip.dispose()
                opening.clip = clip
                draw(opening)
              })
              // a clip that cannot open (no WebGL) leaves the poster
              .catch(() => undefined)
          }
        }
        seen.add(el.id)
        if (!entry.moves) continue
        entry.seconds = Math.max(0, local - clock) / 1000
        entry.node = elementNode(root, el.id)
        draw(entry)
      }
      for (const id of [...entries.keys()]) if (!seen.has(id)) drop(id)
    },
    close() {
      for (const id of [...entries.keys()]) drop(id)
    },
  }
}
