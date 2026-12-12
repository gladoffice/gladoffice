// SPDX-License-Identifier: Apache-2.0
// The CLI's blockId and afterBlockId fields (docs/spec/agent-editors.md, Docs block ids); apart
// from block-ids.ts, which Docs' first open loads, because only the CLI takes them.
import type { Node as PmNode } from '@tiptap/pm/model'
import { blockIds, targetIdList, type ParaIdLookup } from './block-ids'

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
