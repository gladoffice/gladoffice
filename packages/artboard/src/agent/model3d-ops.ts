// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model ops of the design catalog (docs/spec/scene3d-embed.md, AI and outside
 * agents): add a GLB as a 3D model, set its camera, and make it turn on the web. DOM-free: the model is framed from
 * its GLB's bounds; the editor draws the poster when it shows the element.
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument } from '../types'
import { designScaleOf, pageHeight } from '../utils/pages'
import {
  clampCamera,
  createModel3d,
  fitCamera,
  GLB_DATA_URL,
  MODEL3D_VIEWS,
} from '../model3d/camera'
import { glbBounds, glbBytes, glbJson } from '@gladoffice/scene3d-core/embed'
import { glbLoadsOutside } from '../model3d/glad'
import { modelRefId } from '../template-rules/model-sources.mjs'
import {
  boxFields,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  stackIndex,
  type OpRecord,
} from './op-common'

const VIEWS = Object.keys(MODEL3D_VIEWS) as [
  keyof typeof MODEL3D_VIEWS,
  ...(keyof typeof MODEL3D_VIEWS)[],
]
const vec3 = z.tuple([z.number(), z.number(), z.number()])

export const MODEL3D_OP_SCHEMAS = {
  addModel3d: z
    .object({
      op: z.literal('addModel3d'),
      page: pageRef,
      src: z
        .string()
        .describe(
          'the model: model:<id> from the model library (model3d search), a GLB data URL (data:model/gltf-binary;base64,…), or in the CLI a .glb file path',
        ),
      view: z.enum(VIEWS).optional().describe('the view it is framed from (default threeQuarter)'),
      id: z.string().optional(),
      ...boxFields,
      index: stackIndex,
    })
    .describe(
      'Add a 3D model from its GLB, framed from a view; 40% of the page wide (4:3) and centred unless x/y/width/height are given. The editor draws its picture. Returns the new id',
    ),
  setModel3dCamera: z
    .object({
      op: z.literal('setModel3dCamera'),
      id: elementId,
      view: z
        .enum(['reset', ...VIEWS])
        .optional()
        .describe('frame the whole model from this view first (reset: threeQuarter)'),
      azimuth: z.number().optional().describe('degrees about the up axis, any; 0 front, 90 right'),
      elevation: z.number().min(-89).max(89).optional().describe('degrees above the horizon'),
      distance: z.number().positive().optional().describe('metres from the target'),
      fov: z.number().min(5).max(120).optional().describe('vertical field of view, degrees'),
      target: vec3.optional().describe('the point looked at, metres'),
      turn: z
        .number()
        .min(-360)
        .max(360)
        .optional()
        .describe(
          "in a video: degrees a second the camera turns about the target (0: still); ignored when the model's own active camera has keys (the clip plays from it)",
        ),
    })
    .describe(
      "Set a 3D model's orbit camera: a view frames the model, then the numbers given change it; in a video, turn makes it go round (one undo step)",
    ),
  setModel3dInteractive: z
    .object({
      op: z.literal('setModel3dInteractive'),
      id: elementId,
      interactive: z.boolean().describe('Interactive on the web: the exported website turns it'),
      autoRotate: z
        .boolean()
        .optional()
        .describe('with interactive: it turns by itself on the web (default false)'),
    })
    .describe(
      'Make a 3D model turn in the exported website (drag, pinch, arrow keys) or be its picture only; the website folder carries the model and a small viewer (one undo step)',
    ),
} as const

type Model3dOp = {
  [K in keyof typeof MODEL3D_OP_SCHEMAS]: z.infer<(typeof MODEL3D_OP_SCHEMAS)[K]>
}[keyof typeof MODEL3D_OP_SCHEMAS]

export function applyModel3dOp(doc: ArtboardDocument, op: Model3dOp): OpRecord {
  if (op.op === 'addModel3d') {
    const at = pageIndex(doc, op.page)
    const page = doc.pages[at]!
    if (op.id !== undefined && locate(doc, op.id))
      throw new OpError(`element id "${op.id}" is already used`)
    const bytes = GLB_DATA_URL.test(op.src) ? glbBytes(op.src) : null
    if (!bytes || !glbJson(bytes) || glbLoadsOutside(op.src))
      throw new OpError(
        `src: not a GLB. A 3D model is a GLB (binary glTF): give a GLB data URL (data:model/gltf-binary;base64,…), model:<id> from the model library, or (CLI) a .glb file; convert .gltf, .obj or .stl to GLB first${modelRefId(op.src) === undefined ? '' : ` (the library model "${modelRefId(op.src)}" was not found)`}`,
      )
    const width = op.width ?? Math.round(Math.min(doc.width * 0.4, 640 * designScaleOf(doc)))
    const height = op.height ?? Math.round((width * 3) / 4)
    const el = createModel3d({
      src: op.src,
      bounds: glbBounds(bytes),
      x: op.x ?? Math.round((doc.width - width) / 2),
      y: op.y ?? Math.round((pageHeight(doc, page) - height) / 2),
      width,
      height,
      ...(op.view ? { view: op.view } : {}),
    })
    if (op.id !== undefined) el.id = op.id
    const index =
      op.index === undefined ? page.elements.length : Math.min(op.index, page.elements.length)
    page.elements.splice(index, 0, el)
    return { op: op.op, page: page.id, created: el.id }
  }
  const { el } = element(doc, op.id)
  if (el.type !== 'model3d') throw new OpError(`"${op.id}" is a ${el.type}, not a 3D model`)
  if (op.op === 'setModel3dInteractive') {
    if (op.interactive) el.interactive = true
    else delete el.interactive
    if (op.interactive && op.autoRotate) el.autoRotate = true
    else if (!op.interactive || op.autoRotate === false) delete el.autoRotate
    return { op: op.op, id: el.id }
  }
  const { view, azimuth, elevation, distance, fov, target, turn } = op
  if (turn !== undefined) {
    if (turn) el.turn = turn
    else delete el.turn
  }
  let camera = view
    ? fitCamera(el.bounds, el.width / el.height, view === 'reset' ? 'threeQuarter' : view)
    : el.camera
  camera = clampCamera({
    azimuth: azimuth ?? camera.azimuth,
    elevation: elevation ?? camera.elevation,
    distance: distance ?? camera.distance,
    fov: fov ?? camera.fov,
    target: target ?? camera.target,
  })
  el.camera = camera
  return { op: op.op, id: el.id }
}
