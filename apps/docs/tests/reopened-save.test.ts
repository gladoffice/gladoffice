// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { insertRowsOrColumns } from '@gladoffice/docs-core/editor/table-ops'
import { fixture } from './helpers/agent-controller-fixture'

it('adding columns across five sessions keeps pictures and notes in their cells', async () => {
  for (const name of ['06-images-inline.docx', '12-footnotes-endnotes.docx']) {
    let input: Uint8Array = new Uint8Array(
      readFileSync(join(import.meta.dirname, '../../../fixtures/docs', name)),
    )
    const anchors = (cell: string) =>
      cell.match(/<(?:a:blip|w:(?:footnote|endnote)Reference)\b[^>]*>/g) ?? []
    const original = strFromU8(unzipSync(input)['word/document.xml']!)
      .match(/<w:tc\b.*?<\/w:tc>/gs)!
      .map(anchors)
    expect(original.flat().length).toBeGreaterThan(0)
    for (let i = 0; i < 5; i++) {
      const {
        controller: { editor },
        serialize,
      } = await fixture(input)
      const cells: number[] = []
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'docTableCell') cells.push(pos)
      })
      editor.commands.setTextSelection(cells[0]! + 2)
      expect(insertRowsOrColumns(1, 'left', 600)(editor.state, editor.view.dispatch)).toBe(true)
      input = (await serialize()).bytes
      const xml = strFromU8(unzipSync(input)['word/document.xml']!)
      const rows = xml.match(/<w:tr\b.*?<\/w:tr>/gs)!
      const saved = rows.flatMap((row) => {
        const columns = row.match(/<w:tc\b.*?<\/w:tc>/gs)!
        expect(columns).toHaveLength(i + 3)
        return columns.slice(i + 1).map(anchors)
      })
      expect(saved).toEqual(original)
    }
  }
})
