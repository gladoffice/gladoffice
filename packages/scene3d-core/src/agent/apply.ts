// SPDX-License-Identifier: Apache-2.0
/**
 * `applyOps` (docs/spec/scene3d.md, AI and outside agents): a batch of operations from a
 * model as one `SceneDoc.apply`, so one undo step. Before the document sees it, each
 * operation's name and fields are checked against the catalog (a typo gets a did-you-mean),
 * a recipe given as a gallery id becomes that recipe, and on the command line a model given
 * as a file path is read. A rejected batch answers the index, the reason and the usage and
 * changes nothing.
 */
import {
  didYouMean,
  normalizeOps,
  opAliasIndex,
  type OpFailure,
  unknownFieldMessage,
  unknownFieldOf,
} from '@gladoffice/platform/op-catalog'
import type { AgentSurfaceRun } from '@gladoffice/platform/agent-surface'
import { SceneOpError, type SceneDoc } from '../doc/doc'
import type { SceneNode, SceneOp } from '../doc/types'
import {
  SCENE_OP_NAMES,
  sceneOpCatalogBody,
  sceneOpSchema,
  sceneUsage,
  type SceneOpName,
} from './catalog'
import { defaultRecipes, type RecipeLoader } from './guide'
import { LIBRARY_NOT_INSTALLED, type ModelLibrary } from './library'

export interface ApplyOptions {
  /** `./recipe` for gallery ids (default: imported on use) */
  recipes?: RecipeLoader
  /**
   * Reads a model file that `add`'s `node.asset` names by path instead of an asset id (the
   * command line); without it such an asset is refused.
   */
  readModel?(path: string): Promise<{ bytes: Uint8Array; name: string }>
  /** the model library for `{ kind: 'model', library: id }` (without it such a node is refused) */
  library?: ModelLibrary
  /** the undo step's label */
  label?: string
  /** the AI's run: its Stop ends a download, and it is asked once more before anything is built */
  run?: Pick<AgentSurfaceRun<unknown>, 'check' | 'signal'>
  /** runs `write`, which records the built batch as one step: a throw takes the batch back */
  commit?(write: () => void): void
}

export type ApplyResult =
  | {
      applied: true
      ops: number
      /** ids of the nodes the batch added (copies included) */
      created: string[]
      /** ids of the nodes it removed */
      removed: string[]
    }
  | { applied: false; failure: OpFailure }

const MODEL_FILE = /\.(glb|gltf|obj|stl)$/i
const NODE_FIELDS = Object.keys(
  (sceneOpSchema('add').properties!.node as { properties: Record<string, unknown> }).properties,
)

class Rejected extends Error {
  constructor(readonly failure: OpFailure) {
    super(failure.error)
  }
}

const ids = (nodes: SceneNode[], into = new Set<string>()): Set<string> => {
  for (const n of nodes) {
    into.add(n.id)
    ids(n.children, into)
  }
  return into
}

function reject(index: number, op: string, error: string, extra: Partial<OpFailure> = {}): never {
  const usage = (SCENE_OP_NAMES as string[]).includes(op)
    ? { usage: sceneUsage(op as SceneOpName) }
    : {}
  throw new Rejected({ index, op, error, reason: 'op_rejected', ...usage, ...extra })
}

/** unknown fields of `value`, with a did-you-mean from `known` */
function checkFields(index: number, op: string, value: object, known: string[], where = '') {
  for (const key of Object.keys(value)) {
    if (known.includes(key)) continue
    const message = unknownFieldMessage(key, known, where.replace(/\.$/, ''))
    reject(index, op, message, { reason: 'unknown_field', ...unknownFieldOf(message) })
  }
}

/** the batch as the document takes it: names and fields checked, gallery ids and files resolved */
async function prepare(doc: SceneDoc, raw: unknown[], options: ApplyOptions): Promise<SceneOp[]> {
  const out: SceneOp[] = []
  for (let i = 0; i < raw.length; i++) {
    const op = raw[i] as Record<string, unknown> | null
    const name = op && typeof op === 'object' ? op.op : undefined
    if (typeof name !== 'string' || !(SCENE_OP_NAMES as string[]).includes(name)) {
      const guess = typeof name === 'string' ? didYouMean(name, SCENE_OP_NAMES) : undefined
      throw new Rejected({
        index: i,
        op: typeof name === 'string' ? name : '',
        error: `unknown op "${String(name)}". Supported ops: [${SCENE_OP_NAMES.join(', ')}]`,
        reason: 'unknown_op',
        supported: [...SCENE_OP_NAMES],
        ...(guess ? { did_you_mean: guess } : {}),
      })
    }
    const schema = sceneOpSchema(name as SceneOpName)
    checkFields(i, name, op!, Object.keys(schema.properties!))
    if (name !== 'add' || !op!.node || typeof op!.node !== 'object') {
      out.push(op as unknown as SceneOp)
      continue
    }
    const node = { ...(op!.node as Record<string, unknown>) }
    checkFields(i, name, node, NODE_FIELDS, 'node.')
    if (node.kind === 'recipe' && typeof node.recipe === 'string') {
      const source = await (options.recipes ?? defaultRecipes)()
      const gallery = source.galleryList().map((g) => g.id)
      if (!gallery.includes(node.recipe)) {
        const guess = didYouMean(node.recipe, gallery)
        reject(i, name, `no gallery recipe "${node.recipe}". Available: [${gallery.join(', ')}]`, {
          reason: 'target_not_found',
          available: gallery,
          ...(guess ? { did_you_mean: guess } : {}),
        })
      }
      node.recipe = await source.loadGalleryRecipe(node.recipe as string)
    }
    if (node.kind === 'model' && node.library !== undefined) {
      const id = node.library
      if (typeof id !== 'string' || !id) reject(i, name, 'node.library must be a model id')
      if (node.asset !== undefined) reject(i, name, 'give node.asset or node.library, not both')
      if (!options.library) reject(i, name, LIBRARY_NOT_INSTALLED)
      const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
      let bytes: Uint8Array
      try {
        bytes = await options.library!.bytes(id as string, options.run?.signal)
      } catch (error) {
        reject(i, name, message(error), { reason: 'target_not_found' })
      }
      try {
        node.asset = await doc.addAsset(bytes, `${id}.glb`)
      } catch (error) {
        reject(i, name, message(error))
      }
      delete node.library
    }
    if (node.kind === 'model' && typeof node.asset === 'string' && MODEL_FILE.test(node.asset)) {
      if (!options.readModel) reject(i, name, 'node.asset must be the id of a model, not a file')
      try {
        const file = await options.readModel!(node.asset)
        node.asset = await doc.addAsset(file.bytes, file.name)
      } catch (error) {
        if (error instanceof Rejected) throw error
        reject(i, name, error instanceof Error ? error.message : String(error))
      }
    }
    out.push({ ...op!, node } as unknown as SceneOp)
  }
  return out
}

/** A batch with each op in its canonical form (docs/spec/agent-editors.md, Op aliases). */
export const canonicalSceneOps = <T>(ops: T): T =>
  normalizeOps(opAliasIndex(sceneOpCatalogBody().ops), ops)

/** runs `ops` as one undo step of `doc`; a bad batch changes nothing */
export async function applyOps(
  doc: SceneDoc,
  given: unknown,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  const ops = canonicalSceneOps(given)
  if (!Array.isArray(ops) || ops.length === 0)
    return {
      applied: false,
      failure: {
        index: 0,
        op: '',
        error: 'ops must be a non-empty array of scene operations',
        reason: 'op_rejected',
      },
    }
  const before = ids(doc.describe())
  try {
    const ready = await prepare(doc, ops, options)
    await doc.settled()
    options.run?.check()
    await doc.apply(ready, options.label, options)
  } catch (error) {
    if (error instanceof Rejected) return { applied: false, failure: error.failure }
    if (!(error instanceof SceneOpError)) throw error
    const name = error.op as SceneOpName
    const missing = /^no node "([^"]*)"/.exec(error.reason)?.[1]
    const known = [...before]
    const guess = missing !== undefined ? didYouMean(missing, known) : undefined
    return {
      applied: false,
      failure: {
        index: error.index,
        op: error.op,
        error: error.reason,
        reason: missing !== undefined ? 'target_not_found' : 'op_rejected',
        ...((SCENE_OP_NAMES as string[]).includes(name) ? { usage: sceneUsage(name) } : {}),
        ...(missing !== undefined ? { available: known.slice(0, 50) } : {}),
        ...(guess ? { did_you_mean: guess } : {}),
      },
    }
  }
  const after = ids(doc.describe())
  return {
    applied: true,
    ops: ops.length,
    created: [...after].filter((id) => !before.has(id)),
    removed: [...before].filter((id) => !after.has(id)),
  }
}
