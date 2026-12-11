// SPDX-License-Identifier: Apache-2.0
// Stable block ids (docs/spec/agent-editors.md, Docs block ids): a top-level block's id is the
// w14:paraId of the paragraph it was read from, found through its docxIndex; ops take it as a
// target ({ id }), resolved against the document as the earlier ops left it.
import type { Node as PmNode } from '@tiptap/pm/model'
import { paraIdOf, type Block } from '@gladoffice/docx-engine'
import type { Op, Target } from './ops'

/** the w14:paraId (upper case) of the opened file's element `docxIndex` */
export type ParaIdLookup = (docxIndex: number) => string | undefined

export function paraIdLookup(
  blocks: readonly Pick<Block, 'docxIndex' | 'originalXml'>[],
): ParaIdLookup {
  const ids = new Map<number, string>()
  for (const b of blocks) {
    if (b.docxIndex === null || !b.originalXml || ids.has(b.docxIndex)) continue
    const id = paraIdOf(b.originalXml)
    if (id) ids.set(b.docxIndex, id.toUpperCase())
  }
  return (docxIndex) => ids.get(docxIndex)
}

/** each top-level block's id; a second block from the same paragraph (a split) has none */
export function blockIds(doc: PmNode, idOf: ParaIdLookup): (string | undefined)[] {
  const seen = new Set<string>()
  const out: (string | undefined)[] = []
  doc.forEach((node) => {
    const at = node.attrs.docxIndex
    const id = typeof at === 'number' ? idOf(at)?.toUpperCase() : undefined
    if (id && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    } else out.push(undefined)
  })
  return out
}

/** a target's `id` as a list of upper-case ids, or the reason it is not one */
export function targetIdList(id: unknown): string[] | { error: string } {
  const list = Array.isArray(id) ? id : [id]
  if (list.length === 0 || list.some((v) => typeof v !== 'string' || !/^[0-9A-Fa-f]{8}$/.test(v)))
    return { error: 'id must be a block id (8 hex digits, from docs read) or an array of them' }
  return list.map((v) => (v as string).toUpperCase())
}

const ID_FIELDS = [
  ['blockId', 'blockIndex'],
  ['afterBlockId', 'afterBlockIndex'],
] as const

/** a tool's blockId / afterBlockId as the blockIndex / afterBlockIndex the block has now */
export function withBlockIdFields(
  input: Record<string, unknown>,
  doc: PmNode,
  idOf?: ParaIdLookup,
): Record<string, unknown> | { error: string } {
  if (ID_FIELDS.every(([key]) => input[key] === undefined)) return input
  const out = { ...input }
  for (const [key, index] of ID_FIELDS) {
    const id = out[key]
    if (id === undefined) continue
    delete out[key]
    if (out[index] !== undefined) return { error: `give ${key} or ${index}, not both` }
    if (!idOf) return { error: `block ids are not available here; give ${index}` }
    const ids = targetIdList(id)
    if ('error' in ids || ids.length !== 1)
      return { error: `${key} must be one block id (8 hex digits, from docs read)` }
    const at = blockIds(doc, idOf).indexOf(ids[0]!)
    if (at < 0) return { error: `no block has id "${ids[0]}"; docs read lists the ids` }
    out[index] = at
  }
  return out
}

/**
 * An { id } target as the blocks the ids name now: the ids become blockIndexes in `doc`,
 * ANDed with any blockIndexes the target has.
 */
export function withIdIndexes(op: Op, doc: PmNode, idOf?: ParaIdLookup): Op {
  const target = op.target as Target | undefined
  if (target?.id === undefined) return op
  const { id, ...rest } = target
  const ids = targetIdList(id)
  const want = new Set('error' in ids || !idOf ? [] : ids)
  const indexes: number[] = []
  if (idOf)
    blockIds(doc, idOf).forEach((blockId, index) => {
      if (blockId && want.has(blockId) && (!rest.blockIndexes || rest.blockIndexes.includes(index)))
        indexes.push(index)
    })
  return { ...op, target: { ...rest, blockIndexes: indexes } }
}

/** an id target needs the file's ids, and every id it names must be a block's */
export function idTargetError(
  op: Op,
  doc: PmNode,
  idOf: ParaIdLookup | undefined,
  where: string,
): string | null {
  const target = op.target as Target | undefined
  if (target?.id === undefined) return null
  if (!idOf) return `${where}: block ids are not available here; target the block with blockIndexes`
  const ids = targetIdList(target.id)
  if ('error' in ids) return `${where}: ${ids.error}`
  const known = new Set(blockIds(doc, idOf))
  const missing = ids.filter((id) => !known.has(id))
  return missing.length
    ? `${where}: no block has id ${missing.map((id) => `"${id}"`).join(', ')}; docs read lists the ids`
    : null
}
