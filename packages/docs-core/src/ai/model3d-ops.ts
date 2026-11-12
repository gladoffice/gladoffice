// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D picture's ops (docs/spec/docs-model3d.md, AI and outside agents): insertModel3d
 * and setModel3dCamera. No rendering here (the CLI runs in Node): an op leaves the poster
 * stale, and the app draws it when it shows the document. The op catalog is in Docs' first
 * open, so the ops' checks and changes use core's `./embed` only once `loadModel3dCore`
 * has loaded it: `executeTool` does that before an `apply_ops` call that holds a 3D op.
 */
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Model3dCamera, Model3dView } from '@gladoffice/scene3d-core/embed'
import { clampCamera, GLB_DATA_URL, model3dOf, type DocModel3d } from '../model3d/picture'
import type { Op, OpDef, RunEnv, Target, TopBlock } from './ops'

type Core = typeof import('@gladoffice/scene3d-core/embed')
let core: Core | null = null

/** the 3D ops' names */
const MODEL3D_OPS = new Set(['insertModel3d', 'setModel3dCamera'])

/** `ops` hold a 3D op and core has not loaded yet */
export const needsModel3dCore = (ops: unknown): boolean =>
  !core &&
  Array.isArray(ops) &&
  ops.some((op) => !!op && typeof op === 'object' && MODEL3D_OPS.has((op as Op).op))

/** core's plain-number `./embed`, which the 3D ops check and change with */
export async function loadModel3dCore(): Promise<void> {
  core ??= await import('@gladoffice/scene3d-core/embed')
}

/** core, or the error an op reports when it has not loaded (an executor that skipped loadModel3dCore) */
const loaded = (): Core => {
  if (!core) throw new Error('the 3D model code has not loaded')
  return core
}

export interface Model3dOpHelpers {
  validateShape(op: Op, def: OpDef, where: string): string | null
  validateAfterBlockIndex(op: Op, where: string): string | null
  matchTarget(doc: PmNode, target: Target, sel: RunEnv['sel']): TopBlock[]
  topLevelBlocks(doc: PmNode): TopBlock[]
}

/** a transparent 1 × 1 PNG: the poster of a 3D picture until the app draws it */
const BLANK_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
/** core's `MODEL3D_VIEWS` names (model3d-ops.test.ts checks they agree) */
export const MODEL3D_VIEW_NAMES = ['front', 'left', 'top', 'threeQuarter']
const VIEWS = ['reset', ...MODEL3D_VIEW_NAMES]
const NUMBERS = ['azimuth', 'elevation', 'distance', 'fov'] as const

const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const viewOf = (v: unknown): Model3dView => (v === 'reset' ? 'threeQuarter' : (v as Model3dView))

export function model3dOpDefs(h: Model3dOpHelpers): OpDef[] {
  const insertModel3d: OpDef = {
    name: 'insertModel3d',
    signature:
      '{ op: "insertModel3d", afterBlockIndex, src: "data:model/gltf-binary;base64,…", view?: "front"|"left"|"top"|"threeQuarter", widthPx?, heightPx? }  // a 3D picture (a picture with its GLB model beside it; Word 365 shows the model, other programs the picture) after that block (-1 = start of document), framed from view (default threeQuarter), 480 × 360 px by default; its picture is drawn when the document opens in GladOffice',
    keys: ['afterBlockIndex', 'src', 'view', 'widthPx', 'heightPx'],
    target: 'none',
    validate(op, where) {
      const shape =
        h.validateShape(op, insertModel3d, where) ?? h.validateAfterBlockIndex(op, where)
      if (shape) return shape
      if (!core) return `${where}: the 3D model code has not loaded`
      const bytes = typeof op.src === 'string' && GLB_DATA_URL.test(op.src) && core.glbBytes(op.src)
      if (!bytes || !core.glbJson(bytes)) return `${where}: src must be a GLB as a data URL`
      if (op.view !== undefined && (op.view === 'reset' || !VIEWS.includes(String(op.view))))
        return `${where}: view must be one of ${MODEL3D_VIEW_NAMES.join(', ')}`
      for (const k of ['widthPx', 'heightPx'] as const)
        if (op[k] !== undefined && !positive(op[k]))
          return `${where}: ${k} must be a positive number`
      return null
    },
    apply(op, env) {
      const blocks = h.topLevelBlocks(env.tr.doc)
      const after = Number(op.afterBlockIndex)
      if (after >= blocks.length)
        throw new Error(`insertModel3d: afterBlockIndex out of range ${after}`)
      const { fitCamera, glbBounds, glbBytes } = loaded()
      const src = String(op.src)
      const bounds = glbBounds(glbBytes(src)!)
      const w = Number(op.widthPx) || 0
      const h0 = Number(op.heightPx) || 0
      const width = Math.round(w || (h0 ? (h0 * 4) / 3 : 480))
      const height = Math.round(h0 || (width * 3) / 4)
      const model: DocModel3d = {
        src,
        bounds,
        camera: fitCamera(bounds, width / height, viewOf(op.view ?? 'threeQuarter')),
      }
      const node = env.schema.nodes.docProtected!.create({
        docxIndex: null,
        blockType: 'image',
        label: '3D model',
        imageDataUrl: `data:image/png;base64,${BLANK_PNG}`,
        imageWidthPx: width,
        imageHeightPx: height,
        genImage: { base64: BLANK_PNG, mime: 'image/png', widthPx: width, heightPx: height },
        model3d: model,
      })
      const pos = after === -1 ? 0 : blocks[after]!.pos + blocks[after]!.node.nodeSize
      env.tr.insert(pos, node)
      return { op: 'insertModel3d', matched: 1, changed: 1, skippedProtected: 0 }
    },
  }

  const setModel3dCamera: OpDef = {
    name: 'setModel3dCamera',
    signature:
      '{ op: "setModel3dCamera", target, view?: "reset"|"front"|"left"|"top"|"threeQuarter", azimuth?, elevation?, distance?, fov?, target3d?: [x, y, z] }  // 3D pictures only (target nodeType "image"): a view frames the model, then the numbers change the orbit camera (degrees: azimuth about +Y, 0 = front; elevation -89..89; fov 5..120; distance and target3d in metres); the picture is drawn again when GladOffice shows the document',
    keys: ['view', ...NUMBERS, 'target3d'],
    target: 'required',
    validate(op, where) {
      const shape = h.validateShape(op, setModel3dCamera, where)
      if (shape) return shape
      if (!core) return `${where}: the 3D model code has not loaded`
      if (op.view !== undefined && !VIEWS.includes(String(op.view)))
        return `${where}: view must be one of ${VIEWS.join(', ')}`
      for (const k of NUMBERS)
        if (op[k] !== undefined && !(typeof op[k] === 'number' && Number.isFinite(op[k])))
          return `${where}: ${k} must be a number`
      if (op.distance !== undefined && !positive(op.distance))
        return `${where}: distance must be a positive number`
      if (
        op.target3d !== undefined &&
        !(
          Array.isArray(op.target3d) &&
          op.target3d.length === 3 &&
          op.target3d.every((v) => typeof v === 'number' && Number.isFinite(v))
        )
      )
        return `${where}: target3d must be [x, y, z] in metres`
      if (![...NUMBERS, 'view', 'target3d'].some((k) => op[k] !== undefined))
        return `${where}: give a view or at least one of ${[...NUMBERS, 'target3d'].join(', ')}`
      return null
    },
    apply(op, env) {
      const { fitCamera } = loaded()
      const matched = h.matchTarget(env.tr.doc, op.target!, env.sel)
      let changed = 0
      for (const b of matched) {
        const model = b.node.type.name === 'docProtected' ? model3dOf(b.node.attrs) : null
        if (!model) continue
        const w = Number(b.node.attrs.imageWidthPx) || 1
        const hh = Number(b.node.attrs.imageHeightPx) || 1
        let camera: Model3dCamera = op.view
          ? fitCamera(model.bounds, w / hh, viewOf(op.view))
          : model.camera
        camera = { ...camera }
        for (const k of NUMBERS) if (op[k] !== undefined) camera[k] = Number(op[k])
        if (op.target3d) camera.target = [...(op.target3d as [number, number, number])]
        camera = clampCamera(camera)
        if (JSON.stringify(camera) === JSON.stringify(model.camera)) continue
        // the poster stays as it is, stale: the app draws it again
        env.tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, model3d: { ...model, camera } })
        changed++
      }
      return { op: 'setModel3dCamera', matched: matched.length, changed, skippedProtected: 0 }
    },
  }
  return [insertModel3d, setModel3dCamera]
}
