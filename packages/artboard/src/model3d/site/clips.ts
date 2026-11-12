// SPDX-License-Identifier: Apache-2.0
/**
 * A video's 3D clips in its HTML and HyperFrames exports (docs/spec/video.md, 12): each
 * moving 3D model's box gets the exported viewer's markup (`js/model-viewer.js`, the
 * website viewer, `./viewer.ts`) and a CSS animation that is its clock: the deck runtime
 * starts it with the scene, HyperFrames seeks it as it seeks every CSS animation, and the
 * viewer poses the model for its time. The poster stays in the box for a browser without
 * WebGL or script. Loaded only when a video export has a moving 3D model.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { ArtboardDocument, CanvasElement, Model3dElement } from '../../types'
import { modelBytes, movingModel } from '../../export/video/model3d'
import { isVideo } from '../../video/model'

import { CLOCK } from './clip-plan'

export { CLOCK }
/** the clock runs this long: the longest a 3D clip loops (`./clip-plan.ts`), finite for HyperFrames */
const CLOCK_MS = 600_000
const CLOCK_CSS = `@keyframes ${CLOCK}{from{--${CLOCK}:0}to{--${CLOCK}:1}}`

export interface ModelClip {
  el: Model3dElement
  /** ms from the scene's start to the clip's clock: its time, else its group's */
  clock: number
}

/** a video document's moving 3D models, page by page (none for another kind) */
export function movingClips(doc: Pick<ArtboardDocument, 'kind' | 'pages'>): ModelClip[][] {
  if (!isVideo(doc)) return doc.pages.map(() => [])
  return doc.pages.map((page) => {
    const out: ModelClip[] = []
    const walk = (els: readonly CanvasElement[], from: number) => {
      for (const el of els) {
        if (el.hidden) continue
        const start = el.time?.start ?? from
        if (el.type === 'model3d' && movingModel(el)) out.push({ el, clock: start })
        else if (el.type === 'group') walk(el.children, start)
      }
    }
    walk(page.elements, 0)
    return out
  })
}

/** the clips' GLBs as files of the export under `dir`, one per source */
export function glbFiles(
  clips: readonly ModelClip[],
  dir: string,
): { src(el: Model3dElement): string; files: Map<string, Uint8Array> } {
  const paths = new Map<string, string>()
  const files = new Map<string, Uint8Array>()
  for (const { el } of clips) {
    const bytes = modelBytes(el)
    if (!bytes || paths.has(el.src)) continue
    const path = `${dir}/model-${paths.size + 1}.glb`
    paths.set(el.src, path)
    files.set(path, bytes)
  }
  return { src: (el) => paths.get(el.src) ?? el.src, files }
}

interface ClipMarkup {
  /** where the page finds the clip's GLB: a file of the export, or its data URL */
  src(el: Model3dElement): string
  /** the clock's delay in the page: the scene's time in a deck, 0 inside a HyperFrames clip */
  delay(clip: ModelClip): number
  /** the viewer: a file of the export, or its source inlined */
  script: { src: string } | { inline: string }
}

/**
 * `html` with `clips` playing live, or null when none of them is on it. The viewer's
 * script and the clock's keyframes are added once.
 */
export function withModelClips(
  html: string,
  clips: readonly ModelClip[],
  markup: ClipMarkup,
): string | null {
  if (!clips.length) return null
  const page = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  let found = false
  for (const clip of clips) {
    const { el } = clip
    for (const host of page.querySelectorAll<HTMLElement>('[data-el-id]')) {
      if (host.getAttribute('data-el-id') !== el.id) continue
      const box = host.querySelector<HTMLElement>('.artboard-model3d')
      if (!box) continue
      box.setAttribute('data-model3d-src', markup.src(el))
      box.setAttribute('data-model3d-clip', '')
      box.setAttribute(
        'data-model3d-view',
        JSON.stringify({
          camera: el.camera,
          radius: el.bounds.radius,
          ...(el.matrix ? { matrix: el.matrix } : {}),
          ...(el.turn ? { turn: el.turn } : {}),
        }),
      )
      box.style.position = 'relative'
      box.style.animation = `${CLOCK} ${CLOCK_MS}ms linear ${Math.max(0, Math.round(markup.delay(clip)))}ms 1 both`
      found = true
    }
  }
  if (!found) return null
  const style = page.createElement('style')
  style.textContent = CLOCK_CSS
  page.head.append(style)
  // the script goes in as text, so no script sink is touched (Trusted Types)
  const tag =
    'src' in markup.script
      ? `<script type="module" src="${markup.script.src.replace(/"/g, '&quot;')}"></script>`
      : // an inlined viewer must not end its own element
        `<script type="module">${markup.script.inline.replace(/<\/script/gi, '<\\/script')}</script>`
  return `<!doctype html>\n${page.documentElement.outerHTML.replace('</head>', () => `${tag}</head>`)}`
}
