// SPDX-License-Identifier: Apache-2.0
// Zotero's and the other reference managers' fields split over paragraphs, made whole again
// before a save (docs-citation-fields.md); from save-plan.ts, which re-exports it.
import { PLUGIN_CITATION_FIELD_RE } from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'

/** Zotero's fields and the other reference managers' (docs-citation-fields.md) */
const ZOTERO_FIELD_INSTR_RE = PLUGIN_CITATION_FIELD_RE
type ZoteroFieldPart = 'single' | 'begin' | 'inside' | 'end'
interface ZoteroTextRef {
  blockIndex: number
  /** ordinal of the leaf among the block's leaves, for adjacency checks */
  leafIndex: number
  node: PmNode
  markIndex: number
  instr: string
  /** EndNote's citations share one instruction; their records (the code) tell them apart */
  code: string | null
  fieldId: number | null
  part: string | null
}

/**
 * Zotero fields whose result spans paragraphs share a fieldId, and each run's
 * part decides where the field begin/end runs are written. Editing can leave a
 * group without those runs (paragraph deleted, begin run split by Enter, last
 * run's text removed, pasted copy without ids), so the parts are recomputed
 * from document order before saving: the first run begins, the last one ends,
 * and a group interrupted by another field or a non-paragraph block becomes
 * separate fields instead of swallowing what lies between.
 */
export function normalizeZoteroFieldParts(doc: PmNode): PmNode {
  const blocks = doc.content ?? []
  const refs: ZoteroTextRef[] = []
  const leafCounts: number[] = []
  const collect = (node: PmNode, blockIndex: number) => {
    if (node.content) {
      for (const child of node.content) collect(child, blockIndex)
      return
    }
    const leafIndex = leafCounts[blockIndex]++
    if (node.text === undefined) return
    const markIndex = (node.marks ?? []).findIndex(
      (m) => m.type === 'instrField' && ZOTERO_FIELD_INSTR_RE.test(String(m.attrs?.instr ?? '')),
    )
    if (markIndex < 0) return
    const attrs = node.marks![markIndex].attrs ?? {}
    const id = Number(attrs.fieldId)
    refs.push({
      blockIndex,
      leafIndex,
      node,
      markIndex,
      instr: String(attrs.instr ?? ''),
      code: attrs.code == null ? null : String(attrs.code),
      fieldId: Number.isSafeInteger(id) && id > 0 ? id : null,
      part: typeof attrs.fieldPart === 'string' ? attrs.fieldPart : null,
    })
  }
  blocks.forEach((block, index) => {
    leafCounts[index] = 0
    collect(block, index)
  })
  if (refs.length === 0) return doc

  let nextId = Math.max(0, ...refs.map((ref) => ref.fieldId ?? 0)) + 1
  // runs that lost their id (clipboard round trip) rejoin as one field while they
  // touch each other with the same instruction and no other code (or end one paragraph and open the
  // next); two copies of a citation with text between them stay two fields, and
  // they never join a field that kept its id
  const touches = (prev: ZoteroTextRef, next: ZoteroTextRef) =>
    prev.blockIndex === next.blockIndex
      ? next.leafIndex === prev.leafIndex + 1
      : next.blockIndex === prev.blockIndex + 1 &&
        prev.leafIndex === leafCounts[prev.blockIndex] - 1 &&
        next.leafIndex === 0
  const lostId = new Set<ZoteroTextRef>()
  // each rejoined field's code so far: a run with another code is another citation (a
  // field read from a file has it on its first run only)
  const groupCode = new Map<number, string | null>()
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i]
    if (ref.fieldId !== null) continue
    const prev = refs[i - 1]
    const code = prev?.fieldId != null ? groupCode.get(prev.fieldId) : undefined
    const joins =
      prev !== undefined &&
      lostId.has(prev) &&
      prev.instr === ref.instr &&
      (ref.code === null || code == null || code === ref.code) &&
      touches(prev, ref)
    ref.fieldId = joins ? prev.fieldId : nextId++
    groupCode.set(ref.fieldId!, joins ? (code ?? ref.code) : ref.code)
    ref.part = null
    lostId.add(ref)
  }
  const groups = new Map<number, ZoteroTextRef[]>()
  const idsInBlock = new Map<number, Set<number>>()
  for (const ref of refs) {
    const id = ref.fieldId!
    groups.set(id, [...(groups.get(id) ?? []), ref])
    idsInBlock.set(ref.blockIndex, new Set([...(idsInBlock.get(ref.blockIndex) ?? []), id]))
  }
  const isParagraphBlock = (index: number) => {
    const type = blocks[index]?.type
    return type === 'docParagraph' || type === 'docHeading' || type === 'docListItem'
  }
  const desired = new Map<PmNode, { markIndex: number; fieldId: number; part: ZoteroFieldPart }>()
  for (const [id, members] of groups) {
    const segments: ZoteroTextRef[][] = [[members[0]]]
    for (let i = 1; i < members.length; i++) {
      const prev = members[i - 1]
      const cur = members[i]
      let split = false
      for (let b = prev.blockIndex + 1; b < cur.blockIndex && !split; b++) {
        const others = idsInBlock.get(b)
        split = !isParagraphBlock(b) || (others !== undefined && [...others].some((o) => o !== id))
      }
      if (split) segments.push([cur])
      else segments[segments.length - 1].push(cur)
    }
    segments.forEach((segment, si) => {
      const fieldId = si === 0 ? id : nextId++
      segment.forEach((ref, ri) => {
        const part: ZoteroFieldPart =
          segment.length === 1
            ? 'single'
            : ri === 0
              ? 'begin'
              : ri === segment.length - 1
                ? 'end'
                : 'inside'
        const idAttr = Number(ref.node.marks![ref.markIndex].attrs?.fieldId)
        if (idAttr !== fieldId || ref.part !== part)
          desired.set(ref.node, { markIndex: ref.markIndex, fieldId, part })
      })
    })
  }
  if (desired.size === 0) return doc

  const rebuild = (node: PmNode): PmNode => {
    const want = desired.get(node)
    if (want) {
      const marks = node.marks!.map((mark, i) =>
        i === want.markIndex
          ? { ...mark, attrs: { ...mark.attrs, fieldId: want.fieldId, fieldPart: want.part } }
          : mark,
      )
      return { ...node, marks }
    }
    if (!node.content) return node
    let changed = false
    const content = node.content.map((child) => {
      const next = rebuild(child)
      if (next !== child) changed = true
      return next
    })
    return changed ? { ...node, content } : node
  }
  return rebuild(doc)
}
