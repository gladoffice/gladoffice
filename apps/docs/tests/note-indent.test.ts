// SPDX-License-Identifier: Apache-2.0
/** Note entries draw their paragraph indents (docs/spec/docs-word-fidelity.md, section 5). */
import { expect, it } from 'vitest'
import { shownNoteText } from '@gladoffice/docs-core/editor/left-out'
import { makeGapNotesEl } from '../src/renderer/note-dom'

it('a note entry draws its hanging indent', () => {
  const entry = {
    id: '1',
    no: 1,
    text: 'Footnote for lorem ipsum',
    height: 32,
    indentLeftPx: 48,
    indentFirstLinePx: -48,
  }
  const area = makeGapNotesEl([entry], 0, 600, 48, 16, () => {})
  const row = area.querySelector<HTMLElement>('.page-gap-note')!
  expect(row.style.paddingLeft).toBe('48px')
  expect(row.style.textIndent).toBe('-48px')
  // the number stays the first thing on the first line
  expect(row.querySelector('sup')?.textContent).toBe('1')
})

it('a note does not draw its hidden words', () => {
  const richParas = [
    [{ text: 'Seen ' }, { text: 'secret', hidden: true as const }, { text: ' on' }],
  ]
  const entry = { id: '1', no: 1, text: 'Seen secret on', richParas, height: 16 }
  const area = makeGapNotesEl([entry], 0, 600, 16, 16, () => {})
  expect(area.textContent).toBe('1Seen  on')
  // drawn from its plain text: a list of endnotes, or a note edited since
  const secret = { text: 'secret', before: 'Seen ', hidden: true }
  expect(shownNoteText({ text: 'Seen secret on', leftOut: [secret] })).toBe('Seen  on')
  expect(shownNoteText({ text: 'Seen on' })).toBe('Seen on')
})

it('an empty note entry keeps its line', () => {
  // a note whose paragraph holds no text and no number (Word draws its empty line)
  const entry = { id: '3', no: 3, text: '', noRefMark: true as const, height: 18 }
  const area = makeGapNotesEl([entry], 0, 600, 18, 16, () => {})
  const row = area.querySelector<HTMLElement>('.page-gap-note')!
  const line = row.querySelector<HTMLElement>('span')!
  expect(line.style.display).toBe('block')
  expect(line.style.minHeight).toBe('1lh')
})
