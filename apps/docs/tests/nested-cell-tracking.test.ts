// SPDX-License-Identifier: Apache-2.0
// Track Changes in the cells of a nested table (docs-word-fidelity.md, 10).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, settleOutside } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { takeSettled } from '@gladoffice/docs-core/editor/settle-elsewhere'
import JSZip from 'jszip'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { listRevisionEntries, applyRevisionSelection } from '@gladoffice/docs-core/ai/revision-ops'
import { carryNumbers, numberBlocks } from '@gladoffice/docs-core/ai/block-numbers'
import { typedRuns } from '@gladoffice/docs-core/editor/nested-changes'
import { revisionDisplayState } from '@gladoffice/docs-core/editor/revision-view'
import { loadNestedReview } from '@gladoffice/docs-core/editor/nested-review'
import {
  acceptAllRevisions,
  collectRevisions,
  gotoRevision,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editAndSave, run, saved } from './helpers/checked-save'

const p = (content: string) => `<w:p><w:pPr><w:spacing w:after="60"/></w:pPr>${content}</w:p>`
const table = (cell: string) =>
  `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>${cell}</w:tc></w:tr></w:tbl>`
const file = (...cell: string[]) => table(table(cell.join('')) + p('')) + p(run('after'))
const bold = (s: string) =>
  `<w:r><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr><w:t xml:space="preserve">${s}</w:t></w:r>`
const BOB = 'w:author="Bob" w:date="2026-01-02T03:04:00Z"'
const ins = (content: string) => `<w:ins w:id="7" ${BOB}>${content}</w:ins>`
const del = (s: string) =>
  `<w:del w:id="8" ${BOB}><w:r><w:delText xml:space="preserve">${s}</w:delText></w:r></w:del>`

const track = (editor: Editor, enabled = true) =>
  Object.assign(editor.storage.trackChanges, { enabled, author: 'Ann' })
const cellOf = (editor: Editor) =>
  editor.view.dom.querySelector<HTMLElement>('.doc-nested-table td')!
const lines = (editor: Editor) => [...cellOf(editor).children].map((line) => line.textContent)
/** the lines of the cell as a person leaves them; an added one is a new element */
function type(editor: Editor, ...texts: string[]) {
  const td = cellOf(editor)
  expect(td.getAttribute('contenteditable')).toBe('true')
  texts.forEach((text, i) => {
    const line = td.children[i] ?? td.appendChild(document.createElement('div'))
    if (line.textContent !== text) line.textContent = text
  })
  while (td.children.length > texts.length) td.lastElementChild!.remove()
  td.dispatchEvent(new Event('input', { bubbles: true }))
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
}
/** Ann's marks without what differs from run to run */
const plain = (xml: string) =>
  xml
    .replace(/ w14:paraId="\w+"/g, '')
    .replace(/<w:(ins|del) (?=[^>]*w:author="Ann")[^>]*?(\/?)>/g, '<w:$1 Ann$2>')
const cellXml = (xml: string) =>
  plain(xml)
    .replace(/^.*<w:tcW[^>]*><\/w:tcPr>(?=.*<\/w:tbl><w:p>.*<\/w:tbl>)/s, '')
    .split('</w:tc>')[0]!
const save = async (act: (editor: Editor) => void, ...cell: string[]) =>
  saved(await editAndSave(file(...cell), act))

beforeAll(loadNestedReview)
afterEach(() => vi.restoreAllMocks())

describe('typing in a cell of a nested table with Track Changes on', () => {
  it('a word typed in a nested cell is recorded, and nothing else of the file changes', async () => {
    const cell = [p(run('one two')), p(bold('three'))]
    const { xml } = await save(
      (editor) => {
        track(editor)
        type(editor, 'one new two', 'three')
        expect(cellOf(editor).querySelector('.doc-ins')!.textContent).toBe('new ')
      },
      ...cell,
    )
    const typed = `${run('one ')}<w:ins Ann>${run('new ')}</w:ins>${run('two')}`
    expect(plain(xml)).toBe('<w:body>' + file(p(typed), cell[1]!))
  })

  it('a word replaced in formatted text keeps the format of both', async () => {
    const { xml } = await save(
      (editor) => {
        track(editor)
        type(editor, 'a green apple')
      },
      p(run('a ') + bold('red') + run(' apple')),
    )
    const struck = bold('red').replaceAll('w:t', 'w:delText')
    expect(cellXml(xml)).toBe(
      p(
        `${run('a ')}<w:del Ann>${struck}</w:del><w:ins Ann>${bold('green')}</w:ins>${run(' apple')}`,
      ),
    )
  })

  it("typing on in a cell with one's own and another author's changes", async () => {
    const { xml } = await save(
      (editor) => {
        track(editor)
        type(editor, 'one BobXgonetwo')
        expect(lines(editor)).toEqual(['one BobXgonetwo'])
        // one's own letter goes outright, another's word is struck, struck text stays struck
        type(editor, 'one two')
        expect(
          listRevisionEntries(editor.state.doc).map((r) => [r.type, r.author, r.text]),
        ).toEqual([
          ['deletion', 'Ann', 'Bob'],
          ['deletion', 'Bob', 'gone'],
        ])
      },
      p(run('one ') + ins(run('Bob')) + del('gone') + run('two')),
    )
    expect(cellXml(xml)).toMatch(
      /one <\/w:t><\/w:r><w:ins [^>]*"Bob"[^>]*><w:del Ann>.*Bob<.*<\/w:del><\/w:ins><w:del [^>]*"Bob"[^>]*>.*gone.*two/,
    )
  })

  it('an added line and a line taken out are recorded with their paragraph marks', async () => {
    for (const [settle, texts] of [
      [acceptAllRevisions, ['one', 'new', 'three']],
      [rejectAllRevisions, ['one', 'two', 'three']],
    ] as const) {
      const { bytes } = await save(
        (editor) => {
          track(editor)
          const [, two] = cellOf(editor).children
          const added = document.createElement('div')
          added.textContent = 'new'
          two!.before(added)
          two!.remove()
          type(editor, 'one', 'new', 'three')
          settle(editor)
          expect(collectRevisions(editor.state.doc)).toEqual([])
          expect(lines(editor)).toEqual(texts)
        },
        p(run('one')),
        p(run('two')),
        p(run('three')),
      )
      await editAndSave(bytes, (editor) => {
        expect(lines(editor)).toEqual(texts)
      })
    }
    const { xml } = await save(
      (editor) => {
        track(editor)
        type(editor, 'one', 'new')
      },
      p(run('one')),
    )
    expect(xml).toMatch(
      /<w:rPr><w:ins [^>]*"Ann"[^>]*\/><\/w:rPr><\/w:pPr>.*one.*<w:ins [^>]*"Ann"[^>]*>.*new/,
    )
  })

  it('Accept All and Reject All, and one change alone, give the expected files; Undo brings each back', async () => {
    const cell = p(run('one two'))
    for (const [settle, text] of [
      [acceptAllRevisions, 'one six'],
      [rejectAllRevisions, 'one two'],
      [
        (editor: Editor) => {
          applyRevisionSelection(editor, { type: 'insertion' }, 'reject')
          acceptAllRevisions(editor)
        },
        'one ',
      ],
    ] as const) {
      const { xml } = await save((editor) => {
        track(editor)
        type(editor, 'one six')
        const { doc } = editor.state
        expect(collectRevisions(doc).map(({ kind }) => kind)).toEqual(['del', 'ins'])
        settle(editor)
        expect(lines(editor)).toEqual([text])
        editor.commands.undo()
        settle(editor)
      }, cell)
      expect(cellXml(xml).replace(/<\/w:t><\/w:r><w:r><w:t xml:space="preserve">/g, '')).toBe(
        p(run(text)),
      )
    }
  })

  it('Next goes through the changes of one cell, each once', async () => {
    await save(
      (editor) => {
        track(editor)
        type(editor, 'one six')
        editor.commands.setTextSelection(editor.state.doc.content.size - 1)
        const seen = [1, 1, 1].map(() => gotoRevision(editor, 1)!.nested!.index)
        expect(seen).toEqual([0, 1, 0])
      },
      p(run('one two')),
    )
  })

  it('text the view hides stays when the rest of the cell is typed in', async () => {
    const { xml } = await save(
      (editor) => {
        track(editor)
        revisionDisplayState.mode = 'none'
        // what innerText gives with the deleted word hidden
        cellOf(editor).querySelector('.doc-del')!.remove()
        type(editor, 'one two!')
        revisionDisplayState.mode = 'all'
      },
      p(run('one ') + del('gone') + run('two')),
    )
    expect(cellXml(xml)).toMatch(/one <.*"Bob"[^>]*>.*gone.*two<\/w:t><\/w:r><w:ins Ann>.*!</)
    expect(xml.match(/gone/g)).toHaveLength(1)
  })

  it('what is typed on both sides of a change, a field or a mark at once leaves it alone', async () => {
    const PAGE =
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
    for (const enabled of [true, false]) {
      const struck = await save(
        (editor) => {
          track(editor, enabled)
          type(editor, 'aXYZb')
          acceptAllRevisions(editor)
        },
        p(run('A') + del('XYZ') + run('B')),
      )
      expect(cellXml(struck.xml).replace(/<[^>]+>/g, '')).toBe('ab')
      const kept = await save(
        (editor) => {
          track(editor, enabled)
          type(editor, 'xAByC')
        },
        p(run('A') + ins(run('B')) + run('C')),
      )
      expect(cellXml(kept.xml)).toMatch(
        /<w:ins [^>]*"Bob"[^>]*><w:r><w:t[^>]*>B<\/w:t><\/w:r><\/w:ins>/,
      )
      const field = await save(
        (editor) => {
          track(editor, enabled)
          type(editor, 'on 7 ofB')
        },
        p(run('at ') + PAGE + run(' in') + ins(run('B'))),
      )
      expect(cellXml(field.xml)).toContain(' PAGE ')
    }
  })

  it('a listed change keeps its id while others of its cell are settled', async () => {
    const { xml } = await save(
      (editor) => {
        track(editor)
        numberBlocks(editor.state.doc)
        // as the app's agent surface does
        editor.on('transaction', ({ transaction }) => carryNumbers(transaction))
        type(editor, 'one!', 'two!', 'three!')
        expect(listRevisionEntries(editor.state.doc).map(({ id }) => id)).toEqual([
          'r1',
          'r2',
          'r3',
        ])
        applyRevisionSelection(editor, { ids: ['r1'] }, 'accept')
        applyRevisionSelection(editor, { ids: ['r2'] }, 'reject')
      },
      ...['one', 'two', 'three'].map((word) => p(run(word))),
    )
    expect(cellXml(xml).replace(/<(?!w:ins)[^>]+>/g, '')).toBe('one!twothree<w:ins Ann>!')
  })

  it('a deleted letter typed again where the view hides it is an insertion', async () => {
    const { xml } = await save(
      (editor) => {
        track(editor)
        type(editor, 'AC')
        revisionDisplayState.mode = 'none'
        cellOf(editor).querySelector('.doc-del')!.remove()
        type(editor, 'ABC')
        revisionDisplayState.mode = 'all'
        acceptAllRevisions(editor)
      },
      p(run('ABC')),
    )
    expect(cellXml(xml).replace(/<[^>]+>/g, '')).toBe('ABC')
  })

  it('two lines joined alone are recorded, and Reject parts them again', async () => {
    const cell = [p(run('AB')), p(run('CD'))]
    const join = (editor: Editor) => {
      track(editor)
      const [first, second] = [...cellOf(editor).children]
      first!.append(...second!.childNodes)
      second!.remove()
      type(editor, 'ABCD')
      expect(collectRevisions(editor.state.doc).map(({ nested }) => nested!.text)).toEqual(['¶'])
    }
    expect((await save(join, ...cell)).xml).toMatch(/<w:rPr><w:del [^>]*"Ann"/)
    const back = await save(
      (editor) => {
        join(editor)
        rejectAllRevisions(editor)
      },
      ...cell,
    )
    expect(plain(back.xml)).toBe('<w:body>' + file(...cell))
  })

  it('the inserted mark of the last paragraph goes with Reject All', async () => {
    const mark = `<w:p><w:pPr><w:rPr><w:ins w:id="7" ${BOB}/></w:rPr></w:pPr>${run('one')}</w:p>`
    const { xml } = await save((editor) => {
      track(editor)
      type(editor, 'one two')
      rejectAllRevisions(editor)
    }, mark)
    expect(cellXml(xml)).not.toContain('w:ins')
    expect(cellXml(xml).replace(/<[^>]+>/g, '')).toBe('one')
  })

  it('a cell with a tracked format of a paragraph stays closed', async () => {
    const changed = `<w:p><w:pPr><w:jc w:val="center"/><w:pPrChange w:id="7" ${BOB}><w:pPr/></w:pPrChange></w:pPr>${run('one')}</w:p>`
    await editAndSave(file(changed), (editor) => {
      expect(cellOf(editor).getAttribute('contenteditable')).toBe('false')
    })
  })

  it('Accept All and Reject All settle the cells beside one with joined paragraphs', async () => {
    const gone = `<w:p><w:pPr><w:rPr><w:del w:id="7" ${BOB}/></w:rPr></w:pPr>${run('one')}</w:p>`
    const beside = p(run('A') + ins(run('B')) + del('C'))
    const inner = table(gone + p(run('two'))).replace(
      '</w:tr>',
      `<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>${beside}</w:tc></w:tr>`,
    )
    const was = await parseDocx(await buildDocx({ bodyXml: table(inner + p('')) + p('') }))
    for (const [mode, lines, left] of [
      ['accept', /one(?:(?!<\/w:p>).)*!(?:(?!<\/w:p>).)*two/, 'one!twoAB'],
      ['reject', /one.*<\/w:p><w:p>.*two/, 'onetwoAC'],
    ] as const) {
      const element = document.createElement('div')
      const content = blocksToPmDoc(was.blocks) as never
      const editor = new Editor({ element, extensions: editorExtensions, content })
      track(editor)
      type(editor, 'one!', 'two')
      ;(mode === 'accept' ? acceptAllRevisions : rejectAllRevisions)(editor)
      const done = await settleOutside(was.internal.originalBytes, mode)
      const now = await parseDocx(done!.bytes)
      editor.view.dispatch(takeSettled(editor.state.tr, was, now, mode))
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, now.blocks)
      const zip = await JSZip.loadAsync(await saveDocx(now, plan.saveBlocks))
      const xml = await zip.file('word/document.xml')!.async('string')
      expect(xml, mode).not.toMatch(/<w:(ins|del)\b/)
      expect(xml.replace(/<[^>]+>/g, '').trim(), mode).toBe(left)
      expect(xml, mode).toMatch(lines)
      editor.destroy()
    }
  })

  it('is one step of Undo', async () => {
    await save(
      (editor) => {
        const { doc } = editor.state
        track(editor)
        type(editor, 'one', 'x')
        editor.commands.undo()
        expect(editor.state.doc.eq(doc)).toBe(true)
      },
      p(run('one two')),
      p(run('x')),
    )
  })
})

it('typing without tracking in a cell with changes keeps the changes of others', async () => {
  const before = run('one ') + ins(run('Bob')) + del('gone')
  const { xml } = await save(
    (editor) => {
      track(editor, false)
      type(editor, 'one Bobgone two!')
    },
    p(before + run(' two')),
  )
  expect(cellXml(xml).replace(/<\/w:t><\/w:r><w:r><w:t xml:space="preserve">/g, '')).toBe(
    p(before + run(' two!')),
  )
})

it('an emoji half is never split', () => {
  const by = { author: 'Ann' }
  expect(typedRuns([{ text: 'a😀b' }], 'a😃b', by).map((r) => [r.text, !!r.ins, !!r.del])).toEqual([
    ['a', false, false],
    ['😀', false, true],
    ['😃', true, false],
    ['b', false, false],
  ])
})

it('a field is struck and put in as a whole', () => {
  const field = { text: '12', instrField: 'PAGE' }
  expect(typedRuns([{ text: 'p. ' }, field], 'p. 13', { author: 'Ann' })).toMatchObject([
    { text: 'p. ' },
    { ...field, del: { author: 'Ann' } },
    { text: '13', ins: { author: 'Ann' } },
  ])
})

it('the recorder is not in the first load', () => {
  const source = readFileSync(
    join(__dirname, '../../../packages/docs-core/src/editor/nested-review.ts'),
    'utf8',
  )
  expect(source).toContain("await import('./nested-changes')")
  expect(source).not.toMatch(/^import [^t].*nested-changes/m)
})
