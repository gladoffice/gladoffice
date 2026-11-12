// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D picture's ops (docs/spec/docs-model3d.md, AI and outside agents): the checks and
 * changes of insertModel3d and setModel3dCamera. Loaded on use, with core's `./embed`
 * (`./model3d-op-catalog` lists the ops from Docs' first open). No rendering here (the CLI
 * runs in Node): an op leaves the poster stale, and the app draws it when it shows the
 * document.
 */
import {
  clampCamera,
  fitCamera,
  GLB_DATA_URL,
  glbBounds,
  glbBytes,
  glbJson,
  MODEL3D_VIEWS,
  type Model3dCamera,
  type Model3dView,
} from '@gladoffice/scene3d-core/embed'
import { model3dOf, type DocModel3d } from '../model3d/picture'
import { MODEL3D_OP_INFO, type Model3dOpHelpers } from './model3d-op-catalog'
import type { OpDef } from './ops'

/** a transparent 1 × 1 PNG: the poster of a 3D picture until the app draws it */
const BLANK_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const VIEW_NAMES = Object.keys(MODEL3D_VIEWS)
const VIEWS = ['reset', ...VIEW_NAMES]
const NUMBERS = ['azimuth', 'elevation', 'distance', 'fov'] as const

const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const viewOf = (v: unknown): Model3dView => (v === 'reset' ? 'threeQuarter' : (v as Model3dView))

/** the 3D ops' checks and changes, by name */
export function model3dOpRuns(
  h: Model3dOpHelpers,
): Record<string, Pick<OpDef, 'validate' | 'apply'>> {
  const insertModel3d: OpDef = {
    ...MODEL3D_OP_INFO.insertModel3d,
    validate(op, where) {
      const shape =
        h.validateShape(op, insertModel3d, where) ?? h.validateAfterBlockIndex(op, where)
      if (shape) return shape
      const bytes = typeof op.src === 'string' && GLB_DATA_URL.test(op.src) && glbBytes(op.src)
      if (!bytes || !glbJson(bytes)) return `${where}: src must be a GLB as a data URL`
      if (op.view !== undefined && (op.view === 'reset' || !VIEWS.includes(String(op.view))))
        return `${where}: view must be one of ${VIEW_NAMES.join(', ')}`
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
    ...MODEL3D_OP_INFO.setModel3dCamera,
    validate(op, where) {
      const shape = h.validateShape(op, setModel3dCamera, where)
      if (shape) return shape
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
  return { insertModel3d, setModel3dCamera }
}
