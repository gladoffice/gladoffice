// SPDX-License-Identifier: Apache-2.0
import type { Node } from '@tiptap/pm/model'
import type { Block } from '@gladoffice/docx-engine'
import { pmDocToSavePlan, type PmNode } from './convert'

const CHANGE = /<w:(?:ins|del|moveFrom|moveTo|cellIns|cellDel|cellMerge|\w+Change)\b/

/** Whether a save of `doc` still writes a tracked change, in the body blocks that held one. */
export function keepsChanges(doc: Node, blocks: Block[]): boolean {
  const held = blocks.filter((block) => CHANGE.test(block.originalXml ?? ''))
  const indexes = new Set(held.map((block) => block.docxIndex))
  const nodes = doc.children.filter((node) => indexes.has(node.attrs.docxIndex))
  const content = nodes.map((node) => node.toJSON() as PmNode)
  const { saveBlocks } = pmDocToSavePlan({ type: 'doc', content }, held)
  const kept = new Set(saveBlocks.map((b) => (b.kind === 'original' ? b.docxIndex : null)))
  return (
    held.some((block) => block.hidden || kept.has(block.docxIndex)) ||
    // a paragraph as it was opened is not written
    saveBlocks.some((block) => CHANGE.test(JSON.stringify({ ...block, opened: undefined })))
  )
}
