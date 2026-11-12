// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D picture (docs/spec/docs-model3d.md, The 3D picture): a block picture whose `model3d`
 * attribute keeps the GLB, the orbit camera and what the poster was drawn for. Eager in
 * Docs and plain numbers only: the drawing function comes from the app, so neither three.js
 * nor the 3D core's drawing loads until a poster has to be drawn.
 */
import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  clampCamera,
  GLB_DATA_URL,
  glbBytes,
  posterKeyOf,
  posterSize,
  type DrawPoster,
  type Model3dBounds,
  type Model3dCamera,
} from '@gladoffice/scene3d-core/embed'

export interface DocModel3d {
  /** the GLB, `data:model/gltf-binary;base64,…` */
  src: string
  camera: Model3dCamera
  bounds: Model3dBounds
  /** posterKeyOf(camera, width / height) the picture was drawn for */
  posterOf?: string
  /** 16 numbers, column-major: the GLB's coordinates to the scene (Word's am3d:trans) */
  matrix?: number[]
  /** the opened file's picture part, while the picture is that part */
  posterPart?: string
  /** the block's other am3d parts, written back as they came */
  am3d?: Record<string, unknown>
}

type Attrs = Record<string, unknown>

/** the 3D model of a node's attributes, or null */
export const model3dOf = (attrs: Attrs | null | undefined): DocModel3d | null =>
  attrs?.blockType === 'image' && attrs.model3d ? (attrs.model3d as DocModel3d) : null

/** a node is a 3D picture */
export const isModel3dPicture = (node: PmNode | null | undefined): boolean =>
  node?.type.name === 'docProtected' && !!model3dOf(node.attrs)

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

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const vec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(finite)

/** a `model3d` value from outside (paste) checked and cleaned, or null */
export function cleanModel3d(value: unknown): DocModel3d | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.src !== 'string' || !GLB_DATA_URL.test(v.src)) return null
  const c = v.camera as Record<string, unknown> | null
  if (
    !c ||
    !['azimuth', 'elevation', 'distance', 'fov'].every((k) => finite(c[k])) ||
    !vec3(c.target)
  )
    return null
  const b = v.bounds as Record<string, unknown> | null
  const out: DocModel3d = {
    src: v.src,
    camera: clampCamera(c as unknown as Model3dCamera),
    bounds:
      b && vec3(b.center) && finite(b.radius) && b.radius > 0
        ? { center: [...b.center], radius: b.radius }
        : { center: [0, 0, 0], radius: 1 },
  }
  if (typeof v.posterOf === 'string') out.posterOf = v.posterOf
  if (Array.isArray(v.matrix) && v.matrix.length === 16 && v.matrix.every(finite))
    out.matrix = [...v.matrix]
  if (v.am3d && typeof v.am3d === 'object' && !Array.isArray(v.am3d))
    out.am3d = v.am3d as Record<string, unknown>
  return out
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

/** a cheap test whether docx bytes may hold a 3D model: a `.glb` part name in the zip */
export function mayHoldModel3d(bytes: Uint8Array): boolean {
  // ".glb" in the zip's (uncompressed) part names
  for (let i = 0; i + 3 < bytes.length; i++)
    if (
      bytes[i] === 0x2e &&
      bytes[i + 1] === 0x67 &&
      bytes[i + 2] === 0x6c &&
      bytes[i + 3] === 0x62
    )
      return true
  return false
}

/** the document JSON holds a 3D picture */
export const hasModel3dPictures = (json: { content?: { attrs?: Attrs }[] }): boolean =>
  !!json.content?.some((node) => model3dOf(node.attrs))

const refreshKey = new PluginKey('model3dPosters')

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

/** the position of the 3D picture whose DOM holds `target`, or null */
function model3dPictureAt(view: EditorView, target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null
  let found: number | null = null
  view.state.doc.descendants((node, pos) => {
    if (found !== null) return false
    if (!isModel3dPicture(node)) return true
    const dom = view.nodeDOM(pos)
    if (dom && dom.contains(target)) found = pos
    return false
  })
  return found
}

/**
 * Stale posters drawn again (docs/spec/docs-model3d.md, The 3D picture): after a resize, a
 * camera set by the AI or the CLI, a new model. The new poster makes no undo step. Without
 * a drawing function (the CLI) nothing is drawn. A double click on a 3D picture turns it.
 */
export const Model3dPictures = Extension.create<{
  draw: DrawPoster | null
  /** a double click on a 3D picture: Turn (the app's) */
  onTurn: ((pos: number) => void) | null
}>({
  name: 'model3dPictures',
  addOptions() {
    return { draw: null, onTurn: null }
  },
  addProseMirrorPlugins() {
    const { draw, onTurn } = this.options
    if (!draw) return []
    const pending = new Set<string>()
    const refresh = (view: EditorView) => {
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
            view.dispatch(tr.setMeta('addToHistory', false))
          })
          // no WebGL, or a model core cannot read: the picture keeps its poster
          .catch(() => {})
          .finally(() => pending.delete(job))
      }
    }
    return [
      new Plugin({
        key: refreshKey,
        view(view) {
          queueMicrotask(() => {
            if (!view.isDestroyed) refresh(view)
          })
          // a double click on the picture: the picture's own node view keeps mouse presses
          // from ProseMirror (its handles), so the double click is read from the DOM
          const dblclick = (event: MouseEvent) => {
            if (!onTurn || !view.editable) return
            const pos = model3dPictureAt(view, event.target)
            if (pos === null) return
            event.preventDefault()
            onTurn(pos)
          }
          view.dom.addEventListener('dblclick', dblclick)
          return {
            update(next, prev) {
              if (next.state.doc !== prev.doc) refresh(next)
            },
            destroy() {
              view.dom.removeEventListener('dblclick', dblclick)
            },
          }
        },
      }),
    ]
  },
})
