// SPDX-License-Identifier: Apache-2.0
// Stable block ids (docs/spec/agent-editors.md, Docs block ids): a top-level block's id is the
// w14:paraId of the paragraph it was read from, found through its docxIndex; ops take it as a
// target ({ id }), resolved against the document as the earlier ops left it.
import type { Node as PmNode } from '@tiptap/pm/model'
import { paraIdOf, type Block } from '@gladoffice/docx-engine'
import { headingLevelOf, type HeadingStyles } from '../editor/headings'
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

/**
 * A target by { id }, kind of paragraph or heading level as the blocks it names now: these become
 * blockIndexes in `doc`, ANDed with any blockIndexes the target has. A heading numbered through
 * its style is a heading, not a list item.
 */
export function withBlockIndexes(
  op: Op,
  doc: PmNode,
  idOf: ParaIdLookup | undefined,
  styles: HeadingStyles | undefined,
): Op {
  const target = op.target as Target | undefined
  if (!target) return op
  const { id, headingLevel, nodeType, ...rest } = target
  const kind = nodeType?.startsWith('doc') ? nodeType : undefined
  if (id === undefined && headingLevel === undefined && !kind) return op
  const wanted = targetIdList(id)
  const ids = id !== undefined && idOf && !('error' in wanted) ? blockIds(doc, idOf) : []
  const indexes: number[] = []
  doc.forEach((node, _offset, index) => {
    if (id !== undefined && !(ids[index] && (wanted as string[]).includes(ids[index]))) return
    const level = headingLevelOf(node.type.name, node.attrs, styles)
    if (kind && kind !== (level ? 'docHeading' : node.type.name)) return
    if (headingLevel !== undefined && headingLevel !== level) return
    if (!rest.blockIndexes || rest.blockIndexes.includes(index)) indexes.push(index)
  })
  return { ...op, target: { ...rest, ...(kind ? {} : { nodeType }), blockIndexes: indexes } }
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
