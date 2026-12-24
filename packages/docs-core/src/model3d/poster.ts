// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D picture's poster (docs/spec/docs-model3d.md, The 3D picture and Laziness and
 * budgets): the stale check, the drawing and the changes that draw first. Loaded on use,
 * with core's plain-number `./embed`: when a document holding a 3D picture is shown, or a
 * model is inserted, turned or changed. The drawing function comes from the app, so
 * neither three.js nor core's drawing loads until a poster has to be drawn.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { toBase64 } from '@gladoffice/platform/base64'
import type { NobodysChange } from '@gladoffice/platform/document-edits'
import { glbBytes, posterKeyOf, posterSize, type DrawPoster } from '@gladoffice/scene3d-core/embed'
import { NOBODYS } from '../editor/streaming-tail-guard'
import { isModel3dPicture, model3dOf, type DocModel3d } from './picture'

type Attrs = Record<string, unknown>

/** a poster drawn by core's `./embed/draw` (three.js), loaded on the first poster to draw */
export const drawWithCore: DrawPoster = (request) =>
  import('@gladoffice/scene3d-core/embed/draw').then((m) => m.drawPoster(request))

/** the picture's width / height */
const aspectOf = (attrs: Attrs) => {
  const w = Number(attrs.imageWidthPx) || 0
  const h = Number(attrs.imageHeightPx) || 0
  return w > 0 && h > 0 ? w / h : 1
}

/** the key a poster for these attributes is drawn for */
export const model3dPosterKey = (attrs: Attrs, model = model3dOf(attrs)): string =>
  model ? posterKeyOf(model.camera, aspectOf(attrs)) : ''

/** the 3D picture's poster is missing or drawn for another view */
export const isModel3dPosterStale = (attrs: Attrs): boolean => {
  const model = model3dOf(attrs)
  return !!model && model.posterOf !== model3dPosterKey(attrs, model)
}

const cache = new Map<string, string>()
const CACHE_SIZE = 32

/** A poster of `model` for a picture of `widthPx` × `heightPx`: PNG, base64. */
export async function drawModel3dPoster(
  model: DocModel3d,
  widthPx: number,
  heightPx: number,
  draw: DrawPoster,
): Promise<string> {
  const key = `${model.src.length}:${model.src.slice(-64)}:${model.matrix?.join(',') ?? ''}|${posterKeyOf(model.camera, widthPx / heightPx)}|${widthPx}x${heightPx}`
  const hit = cache.get(key)
  if (hit) return hit
  const glb = glbBytes(model.src)
  if (!glb) throw new Error('The 3D model is not a GLB.')
  const png = await draw({
    glb,
    camera: model.camera,
    ...(model.matrix ? { matrix: model.matrix } : {}),
    ...posterSize({ width: widthPx, height: heightPx }),
  })
  const base64 = toBase64(png)
  cache.set(key, base64)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return base64
}

/**
 * The attributes of a 3D picture with `model` and a poster drawn for it (`base64`, PNG): an
 * opened picture swaps its bytes on save (imageReplace), a new one writes them (genImage).
 */
export function model3dPictureAttrs(attrs: Attrs, model: DocModel3d, base64: string): Attrs {
  const width = Math.max(1, Math.round(Number(attrs.imageWidthPx) || 1))
  const height = Math.max(1, Math.round(Number(attrs.imageHeightPx) || 1))
  const next: DocModel3d = { ...model, posterOf: posterKeyOf(model.camera, width / height) }
  delete next.posterPart
  delete next.posterRId
  const original = attrs.docxIndex !== null && attrs.docxIndex !== undefined
  return {
    ...attrs,
    model3d: next,
    imageDataUrl: `data:image/png;base64,${base64}`,
    imageCrop: null,
    imageFillRect: null,
    ...(original
      ? { imageReplace: { base64, mime: 'image/png' } }
      : { genImage: { base64, mime: 'image/png', widthPx: width, heightPx: height } }),
  }
}

/**
 * A change to the 3D picture at `pos` (Turn, View, Replace model, Edit in 3D editor): the
 * poster is drawn for the new model first, then the model and the poster change in one
 * undo step. False when the picture changed meanwhile or the poster cannot be drawn.
 */
export async function changeModel3d(
  editor: Editor,
  pos: number,
  change: (model: DocModel3d) => DocModel3d,
  draw: DrawPoster,
): Promise<boolean> {
  const node = editor.state.doc.nodeAt(pos)
  const model = node && isModel3dPicture(node) ? model3dOf(node.attrs) : null
  if (!node || !model) return false
  const next = change(model)
  const width = Number(node.attrs.imageWidthPx) || 1
  const height = Number(node.attrs.imageHeightPx) || 1
  const base64 = await drawModel3dPoster(next, width, height, draw)
  if (editor.isDestroyed || !editor.isEditable || editor.state.doc.nodeAt(pos) !== node)
    return false
  // its own undo step, never merged with a typing burst before it
  editor.view.dispatch(
    closeHistory(editor.state.tr).setNodeMarkup(
      pos,
      undefined,
      model3dPictureAttrs(node.attrs, next, base64),
    ),
  )
  return true
}

/** stale 3D pictures of the document: their place and the job that names them */
function stalePictures(state: EditorState): { pos: number; node: PmNode; job: string }[] {
  const out: { pos: number; node: PmNode; job: string }[] = []
  state.doc.forEach((node, pos) => {
    if (!isModel3dPicture(node) || !isModel3dPosterStale(node.attrs)) return
    const model = model3dOf(node.attrs)!
    out.push({
      pos,
      node,
      job: `${model.src.length}:${model.src.slice(-64)}|${model3dPosterKey(node.attrs)}|${String(node.attrs.imageWidthPx)}x${String(node.attrs.imageHeightPx)}`,
    })
  })
  return out
}

/**
 * The stale posters of `view` drawn again, each in a transaction that makes no undo step
 * (the `Model3dPictures` plugin's work). `pending` holds the jobs under way.
 */
export function refreshStalePosters(view: EditorView, draw: DrawPoster, pending: Set<string>) {
  for (const { node, job } of stalePictures(view.state)) {
    if (pending.has(job)) continue
    pending.add(job)
    const model = model3dOf(node.attrs)!
    const width = Number(node.attrs.imageWidthPx) || 1
    const height = Number(node.attrs.imageHeightPx) || 1
    void drawModel3dPoster(model, width, height, draw)
      .then((base64) => {
        if (view.isDestroyed) return
        // the picture as it is now, if it still waits for this poster
        const found = stalePictures(view.state).find((p) => p.job === job)
        if (!found) return
        const tr = view.state.tr.setNodeMarkup(
          found.pos,
          undefined,
          model3dPictureAttrs(found.node.attrs, model3dOf(found.node.attrs)!, base64),
        )
        tr.setMeta('addToHistory', false)
        view.dispatch(tr.setMeta(NOBODYS, '3D poster' satisfies NobodysChange))
      })
      // no WebGL, or a model core cannot read: the picture keeps its poster
      .catch(() => {})
      .finally(() => pending.delete(job))
  }
}
