// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D picture's ops in the op catalog (docs/spec/docs-model3d.md, AI and outside agents;
 * Laziness and budgets): their names, signatures and keys, which the catalog lists from
 * Docs' first open. Their checks and changes (`./model3d-ops`, with core's `./embed`) load
 * on use (`../model3d/lazy`): `executeTool` calls `loadModel3dOps` before an `apply_ops` call that holds one.
 */
import type { Node as PmNode } from '@tiptap/pm/model'
import { loadModel3dCode } from '../model3d/picture'
import type { Op, OpDef, RunEnv, Target, TopBlock } from './ops'

export interface Model3dOpHelpers {
  validateShape(op: Op, def: OpDef, where: string): string | null
  validateAfterBlockIndex(op: Op, where: string): string | null
  matchTarget(doc: PmNode, target: Target, sel: RunEnv['sel']): TopBlock[]
  topLevelBlocks(doc: PmNode): TopBlock[]
}

/** what the catalog lists of an op */
type Model3dOpInfo = Pick<OpDef, 'name' | 'signature' | 'keys' | 'target'>

const NUMBERS = ['azimuth', 'elevation', 'distance', 'fov'] as const

export const MODEL3D_OP_INFO = {
  insertModel3d: {
    name: 'insertModel3d',
    signature:
      '{ op: "insertModel3d", afterBlockIndex: n(0-based, -1 = start), src: "data:model/gltf-binary;base64,…", view?: "front"|"left"|"top"|"threeQuarter", widthPx?, heightPx?: n(px >0) }  // a 3D picture (a picture with its GLB model beside it; Word 365 shows the model, other programs the picture) after that block (-1 = start of document), framed from view (default threeQuarter), 480 × 360 px by default; its picture is drawn when the document opens in GladOffice',
    keys: ['afterBlockIndex', 'src', 'view', 'widthPx', 'heightPx'],
    target: 'none',
  },
  setModel3dCamera: {
    name: 'setModel3dCamera',
    signature:
      '{ op: "setModel3dCamera", target, view?: "reset"|"front"|"left"|"top"|"threeQuarter", azimuth?: n(degrees any), elevation?: n(-89..89 degrees), distance?: n(metres >0), fov?: n(5..120 degrees), target3d?: [x, y, z] }  // 3D pictures only (target nodeType "image"): a view frames the model, then the numbers change the orbit camera (degrees: azimuth about +Y, 0 = front; elevation -89..89; fov 5..120; distance and target3d in metres); the picture is drawn again when GladOffice shows the document',
    keys: ['view', ...NUMBERS, 'target3d'],
    target: 'required',
  },
} satisfies Record<string, Model3dOpInfo>

/** the op that makes 3D content: not offered while the 3D switch is off (docs/spec/scene3d.md, Feature switch) */
export const MAKES_3D: readonly string[] = ['insertModel3d']

type Run = Pick<OpDef, 'validate' | 'apply'>
let helpers: Model3dOpHelpers | null = null
let runs: Record<string, Run> | null = null

/** `ops` hold a 3D op whose checks and changes have not loaded yet */
export const needsModel3dOps = (ops: unknown): boolean =>
  !runs &&
  Array.isArray(ops) &&
  ops.some((op) => !!op && typeof op === 'object' && Object.hasOwn(MODEL3D_OP_INFO, (op as Op).op))

/** the 3D ops' checks and changes, with core's `./embed` (docs-core's 3D code on use) */
export async function loadModel3dOps(): Promise<void> {
  if (runs || !helpers) return
  const { model3dOpRuns } = await loadModel3dCode()
  runs ??= model3dOpRuns(helpers)
}

/** The 3D ops as the catalog registers them: until loaded, a 3D op is refused. */
export function model3dOpDefs(h: Model3dOpHelpers): OpDef[] {
  helpers = h
  return Object.values(MODEL3D_OP_INFO).map((info) => ({
    ...info,
    validate: (op, where) =>
      runs ? runs[info.name]!.validate(op, where) : `${where}: the 3D model code has not loaded`,
    apply(op, env) {
      if (!runs) throw new Error(`${info.name}: the 3D model code has not loaded`)
      return runs[info.name]!.apply(op, env)
    },
  }))
}
