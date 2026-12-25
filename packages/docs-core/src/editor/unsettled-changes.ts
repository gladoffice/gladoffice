// SPDX-License-Identifier: Apache-2.0
import type { Node } from '@tiptap/pm/model'
import type { Block, ParsedDoc } from '@gladoffice/docx-engine'
import { pmDocToSavePlan, type PmNode } from './convert'
import { tableHasRevisions } from './revision-view'
import { collectRevisions, hasWayBack } from './revisions'

const CHANGE = /<w:(?:ins|del|moveFrom|moveTo|cellIns|cellDel|cellMerge|\w+Change)\b/

/** The places whose tracked changes Accept All and Reject All leave in the file (for an agent). */
export function placesLeft(doc: Node, parsed: ParsedDoc): string[] {
  const outside = Object.entries(parsed.changesOutsideBody ?? {})
  const places = outside.map(([place, n]) => `${place} (${n})`)
  // what the editor lists is pending, not left, unless it holds no way back
  const pending = collectRevisions(doc).filter(({ kind, from }) => {
    return kind !== 'tablePrChange' || doc.nodeAt(from)!.attrs.prChange.old
  })
  if (!pending.length && keepsChanges(doc, parsed.blocks))
    places.push('the body (a text box, a nested table, or section or table layout)')
  return places
}

/** a nested table copied before its own was settled and pasted since: it has no place in the file */
function holdsOldCopy(doc: Node): boolean {
  let found = false
  doc.descendants(({ type, attrs }) => {
    if (type.name === 'docNestedTable' && !attrs.place) found ||= tableHasRevisions(attrs.model)
  })
  return found
}

/** Whether a save of `doc` still writes a tracked change, in the body blocks that held one. */
export function keepsChanges(doc: Node, blocks: Block[]): boolean {
  const held = blocks.filter((block) => CHANGE.test(block.originalXml ?? ''))
  const indexes = new Set(held.map((block) => block.docxIndex))
  const nodes = doc.children.filter((node) => indexes.has(node.attrs.docxIndex))
  const content = nodes.map((node) => node.toJSON() as PmNode)
  const { saveBlocks } = pmDocToSavePlan({ type: 'doc', content }, held)
  const kept = new Set(saveBlocks.map((b) => (b.kind === 'original' ? b.docxIndex : null)))
  return (
    holdsOldCopy(doc) ||
    held.some((block) => block.hidden || kept.has(block.docxIndex)) ||
    // a paragraph as it was opened is not written
    saveBlocks.some((block) => CHANGE.test(JSON.stringify({ ...block, opened: undefined })))
  )
}
