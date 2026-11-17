// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { formatNoteNumber, noteMarkText, setNoteNumFmts } from '@gladoffice/docs-core/note-format'
import { toRoman } from '@gladoffice/i18n/numbering'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocx } from '@gladoffice/docx-engine'
import { noteLineHeightPx, resolveNoteStyle } from '@gladoffice/docs-core/line-metrics'
import { makeGapNotesEl, measureNoteHeightDom } from '../src/renderer/note-dom'

it('renders corpus 06 literal footnote numbers as superscript', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, 'pagination-corpus/docx/06-with-footnotes.docx')),
  )
  const note = parsed.footnotes[0]
  expect(note.noRefMark).toBe(true)
  const area = makeGapNotesEl([{ ...note, no: 1, height: 40 }], 0, 600, 56, 24, () => {})
  const number = area.querySelector<HTMLElement>('[style*="vertical-align"]')!
  expect(number?.textContent).toBe('1')
  expect(number.style.verticalAlign).toBe('super')
  expect(number.style.fontSize).toBe('0.65em')
  expect(area.textContent).toBe(note.text)
})

it('measures and renders inherited footnote paragraph spacing', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, 'pagination-corpus/docx/06-with-footnotes.docx')),
  )
  const note = parsed.footnotes[0]
  const style = resolveNoteStyle(parsed, note.styleId, note.spacing)
  expect(style).toMatchObject({ spaceAfterTwips: 160, lineRawTwips: 276, lineRule: 'auto' })
  const lineHeightPx = noteLineHeightPx(undefined, style)
  const entry = {
    ...note,
    no: 1,
    height: lineHeightPx + 160 / 15,
    spaceBeforePx: 0,
    spaceAfterPx: 160 / 15,
  }
  const area = makeGapNotesEl([entry], 0, 600, 56, lineHeightPx, () => {})
  const paragraph = area.querySelector<HTMLElement>('.page-gap-note > span')!
  expect(paragraph.style.display).toBe('block')
  expect(parseFloat(paragraph.style.paddingBottom)).toBeCloseTo((8 * 96) / 72)
  expect(area.querySelector<HTMLElement>('.page-gap-note')!.style.minHeight).toBe(
    `${entry.height}px`,
  )
  // jsdom has no layout, but the real hidden measurement DOM must carry the same spacing.
  const bounds = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.parentElement?.style.visibility === 'hidden') {
        expect(this.firstElementChild?.getAttribute('style')).toContain(
          'padding-bottom: 10.666666666666666px',
        )
      }
      return { height: 0 } as DOMRect
    })
  try {
    measureNoteHeightDom(entry, 'footnote', 600, lineHeightPx, 12)
  } finally {
    bounds.mockRestore()
  }
})

it('a raised note number does not lift its note line', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, 'pagination-corpus/docx/06-with-footnotes.docx')),
  )
  const note = parsed.footnotes[0]
  // literal superscript run (corpus 06) and the generated reference mark alike
  for (const entry of [
    { ...note, no: 1, height: 40 },
    { no: 2, id: 'x', text: 'plain', height: 40 },
  ]) {
    const area = makeGapNotesEl([entry], 0, 600, 56, 24, () => {})
    const raised = area.querySelector<HTMLElement>('sup, [style*="vertical-align"]')!
    expect(raised.style.lineHeight).toBe('0')
  }
})

it('a CJK note line takes the document East Asian line factor', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, 'pagination-corpus/docx/06-with-footnotes.docx')),
  )
  const note = parsed.footnotes[0]
  const style = resolveNoteStyle(parsed, note.styleId, note.spacing)
  const latin = noteLineHeightPx(undefined, style)
  // 12 pt x 1.15 lines: Word's PDF pitches the SimSun note lines like the body
  // (25.92 pt with 8 pt after = 17.92 pt lines), not at Calibri's 16.8 pt
  const cjk = noteLineHeightPx(undefined, style, 1.3029)
  expect(cjk).toBeCloseTo(16 * 1.3029 * 1.15, 2)
  expect(cjk).toBeGreaterThan(latin)
  // a shorter East Asian factor never shrinks the line
  expect(noteLineHeightPx(undefined, style, 1)).toBe(latin)
})

describe('note numbering', () => {
  it('endnotes number in lowercase roman, footnotes stay arabic', () => {
    expect(toRoman(1)).toBe('i')
    expect(toRoman(4)).toBe('iv')
    expect(toRoman(9)).toBe('ix')
    expect(toRoman(14)).toBe('xiv')
    expect(noteMarkText('endnote', 3)).toBe('iii')
    expect(noteMarkText('footnote', 3)).toBe('3')
  })

  it('in-text reference marks render roman for endnotes', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [
              { type: 'text', text: '正文' },
              { type: 'docNoteRef', attrs: { kind: 'footnote', id: 'f1', num: 2 } },
              { type: 'docNoteRef', attrs: { kind: 'endnote', id: 'e1', num: 2 } },
            ],
          },
        ],
      } as never,
    })
    // bare number/roman text: the editor-only brackets are CSS ::before/::after
    // (hidden in print so they don't leak into exported PDF text)
    const sups = [...editor.view.dom.querySelectorAll('sup[data-note-ref]')]
    expect(sups.map((s) => s.textContent)).toEqual(['2', 'ii'])
    editor.destroy()
  })

  it('w:numFmt overrides the per-kind default (decimal endnotes, roman footnotes, chicago marks)', () => {
    expect(formatNoteNumber(undefined, 4)).toBe('4')
    expect(formatNoteNumber('upperRoman', 4)).toBe('IV')
    expect(formatNoteNumber('lowerLetter', 27)).toBe('aa')
    expect(formatNoteNumber('upperLetter', 2)).toBe('B')
    expect(formatNoteNumber('chicago', 5)).toBe('**')
    expect(formatNoteNumber('decimalEnclosedCircle', 3)).toBe('3')
    setNoteNumFmts({ endnote: { numFmt: 'decimal' }, footnote: { numFmt: 'lowerRoman' } })
    try {
      expect(noteMarkText('endnote', 1)).toBe('1')
      expect(noteMarkText('footnote', 2)).toBe('ii')
      const editor = new Editor({
        element: document.createElement('div'),
        extensions: editorExtensions,
        content: {
          type: 'doc',
          content: [
            {
              type: 'docParagraph',
              content: [{ type: 'docNoteRef', attrs: { kind: 'endnote', id: 'e1', num: 3 } }],
            },
          ],
        } as never,
      })
      expect(editor.view.dom.querySelector('sup[data-note-ref]')?.textContent).toBe('3')
      editor.destroy()
    } finally {
      setNoteNumFmts({})
    }
    expect(noteMarkText('endnote', 1)).toBe('i')
  })

  it('caps repeat expansion for hostile note numbers', () => {
    expect(formatNoteNumber('lowerLetter', 1)).toBe('a')
    expect(formatNoteNumber('lowerLetter', 27)).toBe('aa')
    expect(formatNoteNumber('lowerLetter', 1e9)).toBe('1000000000')
    expect(formatNoteNumber('chicago', 5)).toBe('**')
    expect(formatNoteNumber('chicago', 1e9)).toBe('1000000000')
    expect(formatNoteNumber('lowerLetter', 1e9).length).toBeLessThan(100)
  })
})
