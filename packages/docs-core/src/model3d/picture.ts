// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D picture (docs/spec/docs-model3d.md, The 3D picture): a block picture whose `model3d`
 * attribute keeps the GLB, the orbit camera and what the poster was drawn for. At rest in
 * Docs' first open, so it imports nothing of the 3D core (Laziness and budgets): the stale
 * check and the drawing (`./poster`, with core's `./embed`) load when a document holding a
 * 3D picture is shown; the drawing function comes from the app.
 */
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { DrawPoster, Model3dBounds, Model3dCamera } from '@gladoffice/scene3d-core/embed'

export interface DocModel3d {
  /** the GLB, `data:model/gltf-binary;base64,…` */
  src: string
  camera: Model3dCamera
  bounds: Model3dBounds
  /** posterKeyOf(camera, width / height) the picture was drawn for (./poster) */
  posterOf?: string
  /** 16 numbers, column-major: the GLB's coordinates to the scene (Word's am3d:trans) */
  matrix?: number[]
  /** the opened file's picture part, while the picture is that part */
  posterPart?: string
  /** the opened file's relationship of that part: save puts the model back on its drawing */
  posterRId?: string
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

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const vec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(finite)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * The data URL a 3D picture holds its GLB in and a camera within its ranges, as core's
 * `GLB_DATA_URL` and `clampCamera` (`@gladoffice/scene3d-core/embed`;
 * model3d-picture.test.ts checks they agree). Repeated here because reading a pasted 3D
 * picture is on Docs' first open, which loads nothing of core.
 */
export const GLB_DATA_URL = /^data:model\/gltf-binary;base64,/
export function clampCamera(c: Model3dCamera): Model3dCamera {
  const azimuth = ((((c.azimuth + 180) % 360) + 360) % 360) - 180
  return {
    azimuth: Object.is(azimuth, -0) ? 0 : azimuth,
    elevation: clamp(c.elevation, -89, 89),
    distance: clamp(c.distance, 1e-4, 1e7),
    fov: clamp(c.fov, 5, 120),
    target: [...c.target],
  }
}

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

/**
 * docs-core's 3D code on use (`./lazy`): the stale check and poster drawing, the 3D ops'
 * checks and changes and the DOCX passes, one chunk for a document with a 3D picture.
 */
export const loadModel3dCode = () => import('./lazy')

const refreshKey = new PluginKey('model3dPosters')

/** the document holds a 3D picture: a plain look at the attributes, nothing of core */
const holdsModel3d = (view: EditorView): boolean => {
  let found = false
  view.state.doc.forEach((node) => {
    found ||= isModel3dPicture(node)
  })
  return found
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
 * a drawing function (the CLI) nothing is drawn; `true` draws with core's `./embed/draw`,
 * loaded on use (the app). The stale check (`./poster`) loads only for a document that
 * holds a 3D picture. A double click on a 3D picture turns it.
 */
export const Model3dPictures = Extension.create<{
  draw: DrawPoster | true | null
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
      if (!holdsModel3d(view)) return
      void loadModel3dCode().then(({ refreshStalePosters, drawWithCore }) => {
        if (!view.isDestroyed)
          refreshStalePosters(view, draw === true ? drawWithCore : draw, pending)
      })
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
