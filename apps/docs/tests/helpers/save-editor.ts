// SPDX-License-Identifier: Apache-2.0
// Save an editor's document the way the app does (pmDocToSavePlan + saveDocx over a blank
// package), so tests can assert the written OOXML and the reopened file.
import type { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { buildBlankDocx, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'

export async function saveEditorDocx(editor: Editor) {
  const parsed = await parseDocx(await buildBlankDocx())
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const bytes = await saveDocx(parsed, plan.saveBlocks)
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  return { bytes, xml, tables: xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [] }
}
