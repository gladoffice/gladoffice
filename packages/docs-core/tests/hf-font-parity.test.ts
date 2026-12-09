// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Header/footer formatting and Font dialog fields: the agent,
// `docs apply` and MCP reach the header/footer formatting and the Font dialog's fields.
import { Editor } from '@tiptap/core'
import { PAGE_MARK } from '@gladoffice/docx-engine'
import { beforeAll, expect, it } from 'vitest'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { editorExtensions } from '../src/editor/extensions'
import { applyHfText, hfEditText } from '../src/editor/hf-text'

beforeAll(() => loadMoreOps())

it('set_header_footer aligns, formats and adds a date field, and reading shows its token', () => {
  const next = applyHfText({ text: '' }, 'Draft {DATE}\n{PAGE}', {
    align: 'right',
    font: { bold: true, fontSize: 9, fontFamily: 'Arial', color: '#336699' },
  })
  expect(next.paras!.map((p) => p.align)).toEqual(['right', 'right'])
  const [draft, date] = next.paras![0]!.runs
  expect(draft).toMatchObject({ text: 'Draft ', bold: true, sizeHalfPoints: 18, color: '336699' })
  expect(draft!.fontAscii).toBe('Arial')
  expect(date).toMatchObject({ instrField: 'DATE', bold: true })
  expect(date!.text).toMatch(/\d/)
  expect(next.paras![1]!.runs[0]!.text).toBe(PAGE_MARK)
  expect(hfEditText(next)).toBe('Draft {DATE}\n{PAGE}')
  // other text changed: the field stays a field, the format stays
  const again = applyHfText(next, 'Final {DATE}\n{PAGE}')
  expect(again.paras![0]!.runs[1]).toMatchObject({ instrField: 'DATE', bold: true })
  expect(again.paras![0]!.align).toBe('right')
  // a Word date with its own format keeps its code; a time field is a field too
  const word = { text: '', paras: [{ runs: [{ text: '2026', instrField: 'DATE \\@ "yyyy"' }] }] }
  expect(hfEditText(word)).toBe('{DATE}')
  const kept = applyHfText(word, 'Year {DATE} at {TIME}').paras![0]!.runs
  expect(kept.map((r) => r.instrField)).toEqual([undefined, 'DATE \\@ "yyyy"', undefined, 'TIME'])
  expect(applyHfText(null, 'constructor').paras![0]!.runs).toEqual([{ text: 'constructor' }])
})

it("setFont writes the Font dialog's effects, scale, spacing, position and kerning", () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent({
    type: 'doc',
    content: [
      { type: 'docParagraph', attrs: { docxIndex: 0 }, content: [{ type: 'text', text: 'Word' }] },
    ],
  } as never)
  const outcome = executeOps(editor, [
    {
      op: 'setFont',
      target: { blockIndexes: [0] },
      doubleStrike: true,
      caps: 'small',
      hidden: true,
      scale: 150,
      spacing: -1.5,
      position: 3,
      kerning: 8,
    },
  ])
  expect(outcome.ok, outcome.summary).toBe(true)
  const mark = editor.state.doc.firstChild!.firstChild!.marks.find(
    (m) => m.type.name === 'docTextStyle',
  )
  expect(mark?.attrs).toMatchObject({
    dstrike: true,
    caps: 'small',
    vanish: true,
    vanishOwn: true,
    charScalePct: 150,
    charSpacingTwips: -30,
    positionHalfPoints: 6,
    kernHalfPoints: 16,
  })
  expect(mark?.attrs.charScaleEm).not.toBeNull()
  editor.destroy()
})
