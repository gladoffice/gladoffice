// SPDX-License-Identifier: Apache-2.0
// Fields without a result (docs/spec/docs-source-roundtrip.md, Fields without a result): the
// page shows a label, the text holds nothing, and the file gets neither.
import { parseDocx } from '@gladoffice/docx-engine'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { buildDocumentContext } from '@gladoffice/docs-core/ai/protocol/context'
import { serializeRangeToHtml } from '@gladoffice/docs-core/ai/protocol/serialize'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'
import {
  collectFields,
  fieldMarks,
  fieldRangeAt,
  setFieldInstr,
} from '@gladoffice/docs-core/editor/field-codes'
import { instrFieldRanges } from '@gladoffice/docs-core/editor/layout-field-decos'
import { applyHfText, hfEditText } from '@gladoffice/docs-core/editor/hf-text'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import {
  acceptAllRevisions,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import { renderTextboxSpec } from '@gladoffice/docs-core/editor/protected-render'
import { exportContent } from '@gladoffice/docs-core/export-content'
import { documentTextForWordCount } from '@gladoffice/docs-core/word-count'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { DOMSerializer } from '@tiptap/pm/model'
import type { Node as PM } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildStandaloneHtml } from '../src/renderer/html-export'
import { appendNoteRuns } from '../src/renderer/note-dom'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, finisher, run, saved } from './helpers/checked-save'

beforeAll(() => loadMoreOps())
const NO_FIELD_RESULT = '\u200b'
const textIn = (node: PmNode): string =>
  (node.text ?? '') + (node.content ?? []).map(textIn).join('')
const labelsIn = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-field-label]')].map((e) => e.getAttribute('data-field-label'))
const isEmptyField = (n: PM) => n.type.name === 'docXeMark' && !!n.attrs.kept?.fldXml

const p = (inner: string) => `<w:p>${inner}</w:p>`
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const code = (instr: string) =>
  `<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>`
const field = (instr: string, result = '') =>
  mark('begin') + code(instr) + mark('separate') + result + mark('end')
const simple = (instr: string, result = '') =>
  `<w:fldSimple w:instr=" ${instr} ">${result}</w:fldSimple>`
const cell = (inner: string) =>
  '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
  `<w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl>${p('')}`

/** what a saved body reads: its text (a tracked deletion's too) and its fields' codes */
const textOf = (xml: string) =>
  [...xml.matchAll(/<w:(?:t|delText)(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join('')
const codesOf = (xml: string) =>
  [...xml.matchAll(/<w:(?:instrText|delInstrText)[^>]*>([^<]*)|w:instr="([^"]*)"/g)].map((m) =>
    (m[1] ?? m[2])!.trim(),
  )

/** the place of the `n`th empty field's character */
function emptyAt(editor: Editor, n = 0): number {
  const at: number[] = []
  editor.state.doc.descendants((node, pos) => void (isEmptyField(node) && at.push(pos)))
  return at[n] ?? -1
}
const type = (editor: Editor, text: string, from: number, to = from) =>
  editor.view.dispatch(editor.state.tr.insertText(text, from, to))

describe('an edit at a field without a result', () => {
  const NAME = field('MERGEFIELD Name')
  const TOTAL = field('REF Total \\h')
  type Case = [name: string, inner: string, edit: (editor: Editor) => void, text: string]
  const cases: Case[] = [
    ['am typed before it', NAME, (e) => type(e, 'am', emptyAt(e)), 'Dear am tail'],
    ['am typed after it', NAME, (e) => type(e, 'am', emptyAt(e) + 1), 'Dear am tail'],
    ['a REF: 5 typed after it', TOTAL, (e) => type(e, ' 5', emptyAt(e) + 1), 'Dear  5 tail'],
    [
      // what a browser does with a caret inside the field's element
      'XY put under its own mark',
      NAME,
      (e) => {
        const at = emptyAt(e)
        const { marks } = e.state.doc.nodeAt(at)!
        e.view.dispatch(e.state.tr.insert(at + 1, e.schema.text('Y', marks)))
        e.view.dispatch(e.state.tr.insert(at, e.schema.text('X', marks)))
      },
      'Dear XY tail',
    ],
    [
      'its paragraph split at it',
      NAME,
      (e) => e.commands.insertContentAt(emptyAt(e), '¶'),
      'Dear ¶ tail',
    ],
    [
      'Enter before it, then joined back',
      NAME,
      (e) => {
        const at = emptyAt(e)
        e.view.dispatch(e.state.tr.split(at))
        e.view.dispatch(e.state.tr.join(at + 1))
      },
      'Dear  tail',
    ],
    [
      'Enter after it',
      NAME,
      (e) => e.view.dispatch(e.state.tr.split(emptyAt(e) + 1)),
      'Dear  tail',
    ],
    [
      'all bold, then Clear Formatting',
      NAME,
      (e) => {
        e.chain().selectAll().setMark('bold').run()
        e.chain().selectAll().unsetAllMarks().run()
        type(e, '!', emptyAt(e))
      },
      'Dear ! tail',
    ],
    [
      'its label searched for',
      field('MERGEFIELD he_she'),
      (e) =>
        void executeOps(e, [
          { op: 'findReplace', find: '«he_she»', replace: 'she' },
          { op: 'findReplace', find: 'tail', replace: 'she' },
        ]),
      'Dear  she',
    ],
    [
      'typed, then undone',
      NAME,
      (e) => {
        e.view.dispatch(closeHistory(e.state.tr))
        type(e, 'XY', emptyAt(e) + 1)
        e.commands.undo()
        type(e, '!', emptyAt(e))
      },
      'Dear ! tail',
    ],
  ]
  for (const track of [false, true])
    it.each(cases)(`%s${track ? ', with Track Changes' : ''}`, async (_name, inner, edit, text) => {
      const { xml } = saved(
        await editAndSave(p(run('Dear ') + inner + run(' tail')), (editor) => {
          editor.storage.trackChanges.enabled = track
          edit(editor)
        }),
      )
      const kept = xml.replace(/<w:del [\s\S]*?<\/w:del>/g, '')
      expect(textOf(kept)).toBe(text)
      expect(xml).not.toMatch(/[«»\u200b]/)
      expect(codesOf(xml)).toEqual(codesOf(inner))
    })

  it('typed over, or its paragraph deleted, the field goes as any text does', async () => {
    const over = saved(
      await editAndSave(p(run('Dear ') + NAME + run(' tail')), (e) =>
        type(e, 'Ann', emptyAt(e), emptyAt(e) + 1),
      ),
    )
    expect(textOf(over.xml)).toBe('Dear Ann tail')
    expect(codesOf(over.xml)).toEqual([])
    const gone = await editAndSave(p(run('a') + NAME) + p(run('b')), (e) => {
      e.commands.deleteRange({ from: 0, to: e.state.doc.child(0).nodeSize })
    })
    expect(codesOf(saved(gone).xml)).toEqual([])
  })

  it('deleted with Track Changes, its code is struck and nothing else', async () => {
    const { xml } = saved(
      await editAndSave(p(run('Dear ') + NAME + run(' tail')), (e) => {
        e.storage.trackChanges.enabled = true
        e.commands.deleteRange({ from: emptyAt(e), to: emptyAt(e) + 1 })
      }),
    )
    expect(xml).toMatch(/<w:del [^>]*>.*<w:delInstrText[^>]*> ?MERGEFIELD Name/)
    expect(textOf(xml)).toBe('Dear  tail')
  })

  it.each(['Total', 'Total 1999', 'Grand Total', 'Sum'])(
    'a REF brought up to date shows its target, %s',
    async (target) => {
      const mark = `<w:bookmarkStart w:id="1" w:name="Total"/>${run(target)}<w:bookmarkEnd w:id="1"/>`
      const { xml } = saved(
        await editAndSave(p(mark) + p(run('See ') + field('REF Total')), (e) => {
          expect(executeOps(e, [{ op: 'updateFields', scope: 'REF' }]).ok).toBe(true)
        }),
      )
      expect(textOf(xml)).toBe(`${target}See ${target}`)
    },
  )
})

describe('a result put into a field without one', () => {
  const look = '<w:rPr><w:b/><w:color w:val="C00000"/><w:sz w:val="40"/></w:rPr>'
  const styled = field('REF Total').replaceAll('<w:r>', `<w:r>${look}`)
  const italic = '<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">See </w:t></w:r>'
  const target = `<w:bookmarkStart w:id="1" w:name="Total"/>${run('Sum')}<w:bookmarkEnd w:id="1"/>`
  const resultOf = (xml: string) =>
    /<w:r>(?:(?!<w:r>).)*<w:t[^>]*>Sum<\/w:t><\/w:r>(?=<w:r>)/.exec(xml)![0]
  const updates: [string, (e: Editor) => void][] = [
    ['updateFields', (e) => void executeOps(e, [{ op: 'updateFields', scope: 'REF' }])],
    [
      'the marks Update Field gives it',
      (e) => {
        const at = emptyAt(e)
        const marks = [...fieldMarks(e.state.doc.nodeAt(at)!)]
        e.view.dispatch(e.state.tr.replaceWith(at, at + 1, e.schema.text('Sum', marks)))
      },
    ],
  ]
  it.each(updates)('has the format of the code: %s', async (_name, update) => {
    const { xml } = saved(await editAndSave(p(target) + p(italic + styled + run('.')), update))
    const result = resultOf(xml.slice(xml.indexOf('See ')))
    expect(result).toContain('<w:b/>')
    expect(result).toContain('w:val="C00000"')
    expect(result).toContain('<w:sz w:val="40"/>')
    expect(result).not.toContain('<w:i/>')
  })

  it('has also what was given to the whole paragraph before', async () => {
    const { xml } = saved(
      await editAndSave(p(target) + p(italic + styled + run('.')), (e) => {
        e.chain().selectAll().setMark('strike').run()
        updates[0]![1](e)
      }),
    )
    const result = resultOf(xml.slice(xml.indexOf('See ')))
    expect(result).toContain('<w:b/>')
    expect(result).toContain('<w:strike/>')
  })

  const strike = (e: Editor) => void e.chain().selectAll().setMark('strike').run()
  const codeOf = (xml: string) => xml.slice(xml.indexOf('See '), xml.indexOf('>.<'))
  const NEW_LOOK = '<w:rPr><w:b/><w:strike/><w:color w:val="C00000"/><w:sz w:val="40"/>'

  it('its code takes the format too, which Word gives to a result it puts in', async () => {
    const body = p(italic + styled + field('MERGEFIELD Name') + run('.'))
    const { xml } = saved(await editAndSave(body, strike))
    const code = codeOf(xml)
    expect(code.split(`<w:r>${NEW_LOOK}</w:rPr><w:`)).toHaveLength(5)
    // the four runs of the merge field, and the full stop
    expect(code.split('<w:r><w:rPr><w:strike/></w:rPr><w:')).toHaveLength(6)
    expect(codesOf(xml)).toEqual(['REF Total', 'MERGEFIELD Name'])
    // Clear Formatting takes it from the code as from the text
    const plain = saved(
      await editAndSave(body, (e) => void e.chain().selectAll().unsetAllMarks().run()),
    )
    expect(plain.xml).not.toMatch(/<w:(?:b|sz)\b/)
  })

  it('a run of the code that looked otherwise keeps its own format', async () => {
    const grey = '<w:rPr><w:color w:val="808080"/></w:rPr>'
    const mixed = styled.replace(`${look}<w:instrText`, `${grey}<w:instrText`)
    const { xml } = saved(await editAndSave(p(italic + mixed + run('.')), strike))
    expect(xml).toContain(`${grey}<w:instrText`)
    expect(codeOf(xml).split(NEW_LOOK)).toHaveLength(4)
  })

  it('with Track Changes the format of its code is recorded, and rejected or accepted', async () => {
    const body = p(italic + styled + run('.'))
    const tracked = (e: Editor) => {
      e.storage.trackChanges.enabled = true
      strike(e)
    }
    const { xml, bytes } = saved(await editAndSave(body, tracked))
    expect(codeOf(xml).split(`${NEW_LOOK}<w:rPrChange `)).toHaveLength(5)
    for (const settle of ['here', 'reopened']) {
      const settled = async (mode: 'accept' | 'reject') =>
        saved(
          await editAndSave(settle === 'here' ? body : bytes, (e) => {
            if (settle === 'here') tracked(e)
            e.storage.trackChanges.enabled = false
            expect(collectRevisions(e.state.doc).length).toBeGreaterThan(0)
            ;(mode === 'accept' ? acceptAllRevisions : rejectAllRevisions)(e)
          }),
        ).xml
      expect(await settled('reject'), settle).toContain(styled)
      const accepted = await settled('accept')
      expect(accepted, settle).not.toContain('rPrChange')
      expect(codeOf(accepted).split(`${NEW_LOOK}</w:rPr>`), settle).toHaveLength(5)
    }
  })

  it('the code and its paragraph stay as they were read until then', async () => {
    const body = p(italic + styled + run('.'))
    expect(saved(await editAndSave(body, () => {})).xml).toContain(body)
    const { xml } = saved(await editAndSave(body, (e) => type(e, '!', after(e, 'See '))))
    expect(xml).toContain(styled)
    await editAndSave(body, (e) => {
      expect(serializeRangeToHtml(e, 0, 1)).not.toMatch(/<(?:strong|b)>\s*<\/|Total/)
    })
  })
})

it('its code can be shown, edited and given a result, and the page number of a PAGEREF is drawn', async () => {
  const { xml } = saved(
    await editAndSave(p(run('A ') + field('PAGEREF Total') + field('PAGEREF Total')), (e) => {
      const codes = collectFields(e.state.doc).map((f) => f.instr)
      expect(codes).toEqual(['PAGEREF Total', 'PAGEREF Total'])
      expect(instrFieldRanges(e.state.doc).map((f) => f.to - f.from)).toEqual([1, 1])
      const at = emptyAt(e)
      expect(fieldRangeAt(e.state, at)).toMatchObject({ from: at, to: at + 1 })
      expect(setFieldInstr(e, fieldRangeAt(e.state, at)!, 'PAGEREF Sum', '7')).toBe(true)
    }),
  )
  expect(textOf(xml)).toBe('A 7')
  expect(codesOf(xml)).toEqual(['PAGEREF Sum', 'PAGEREF Total'])
})

it('typed before and after, saved, reopened', async () => {
  const body = p(run('A ') + field('MERGEFIELD Name') + run(' B ') + field('PAGE') + run(' C'))
  let first = ''
  const { xml, bytes } = saved(
    await editAndSave(body, (e) => {
      first = JSON.stringify(e.getJSON())
      for (const n of [0, 1]) {
        type(e, 'x', emptyAt(e, n))
        type(e, 'y', emptyAt(e, n) + 1)
      }
    }),
  )
  expect(textOf(xml)).toBe('A xy B xy C')
  expect(codesOf(xml)).toEqual(codesOf(body))
  const { blocks } = await parseDocx(bytes)
  expect(blocks[0]!.runs!.map((r) => r.instrField ?? r.text)).toEqual([
    'A x',
    'MERGEFIELD Name',
    'y B x',
    'PAGE',
    'y C',
  ])
  expect(first).not.toContain('\u200b')
})

describe('two equal fields side by side', () => {
  const RES = run('RES')
  const kinds = [
    ['a MERGEFIELD', field('MERGEFIELD Name', RES)],
    ['a simple MERGEFIELD', simple('MERGEFIELD Name', RES)],
    ['a MERGEFIELD without a result', field('MERGEFIELD Name')],
    ['a REF', field('REF Total \\h', RES)],
    ['a CITATION', field('CITATION Lee24', RES)],
  ] as const
  const places: [string, (inner: string) => string][] = [
    ['the body', p],
    ['a cell', (inner) => cell(p(inner))],
    ['a content control', (inner) => `<w:sdt><w:sdtContent>${p(inner)}</w:sdtContent></w:sdt>`],
  ]
  for (const [place, wrap] of places)
    it.each(kinds)(`%s in ${place} stays two when its paragraph is edited`, async (_name, one) => {
      const body = wrap(run('Lead') + one + one)
      const { xml } = saved(await editAndSave(body, (e) => type(e, '!', after(e, 'Lead'))))
      expect(textOf(xml)).toBe(textOf(body).replace('Lead', 'Lead!'))
      expect(codesOf(xml)).toEqual(codesOf(body))
    })

  it('one deleted leaves the other', async () => {
    const { xml } = saved(
      await editAndSave(p(run('Lead') + kinds[0][1] + kinds[0][1]), (e) => {
        const at = after(e, 'Lead')
        e.commands.deleteRange({ from: at, to: at + 3 })
      }),
    )
    expect(codesOf(xml)).toEqual(['MERGEFIELD Name'])
    expect(textOf(xml)).toBe('LeadRES')
  })

  it('one lost by the writer refuses the save, one deleted by the person does not', async () => {
    const one = field('MERGEFIELD Name', RES)
    const lost = await editAndSave(
      p(run('Lead') + one + one),
      (e) => type(e, '!', after(e, 'Lead')),
      finisher((xml) =>
        xml.replace(/<w:r><w:fldChar w:fldCharType="begin"\/>.*?"end"\/><\/w:r>/, ''),
      ),
    )
    expect(lost.refused).toBe('word/document.xml: MERGEFIELD Name')
  })
})

it('the same character in the text of a file, or in a result, is written back', async () => {
  const zero = NO_FIELD_RESULT
  const body = p(run(`Lead a${zero}b`) + run(zero) + field('MERGEFIELD Name', run(`x${zero}y`)))
  const { xml } = saved(await editAndSave(body, (e) => type(e, '!', after(e, 'Lead'))))
  expect(textOf(xml)).toBe(textOf(body).replace('Lead', 'Lead!'))
})

const RATE = `<w:bookmarkStart w:id="3" w:name="Rate"/>${run('5%')}<w:bookmarkEnd w:id="3"/>`

describe('what a field without a result reads as', () => {
  const heading = '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
  const body =
    p(heading + run('To ') + field('MERGEFIELD Name')) +
    p(run('See ') + field('REF Total') + field('DATE')) +
    // a SET that Word has run shows nothing either
    p(run('Set ') + field('SET Rate "5%"', RATE))

  it('nothing, to a reader; its label, on the page', async () => {
    await editAndSave(body, (e) => {
      const { doc } = e.state
      const outside = {
        reader: textIn(exportContent(e.getJSON()).document as PmNode),
        words: documentTextForWordCount(doc),
        html: serializeRangeToHtml(e, 0, doc.childCount - 1),
        outline: buildDocumentContext(e),
        headings: JSON.stringify(collectHeadings(doc)),
      }
      for (const text of Object.values(outside)) {
        expect(text).toContain('To')
        expect(text).not.toMatch(/[«»\u200b]|5%/)
      }
      expect(labelsIn(e.view.dom)).toEqual(['«Name»', 'Total'])
      expect(e.view.dom.textContent).not.toMatch(/[«»\u200b]/)
      expect(buildStandaloneHtml(e.view.dom, { title: 'T' })).not.toMatch(/data-field-label|«|5%/)
    })
  })

  it('a SET that has run keeps its bookmark when its paragraph is edited', async () => {
    const { xml } = saved(
      await editAndSave(p(run('Set ') + field('SET Rate "5%"', RATE)), (e) => type(e, '!', 5)),
    )
    expect(xml).toMatch(/Set !.*SET Rate "5%".*w:name="Rate"\/>.*5%.*<w:bookmarkEnd/)
    expect(xml).not.toContain('\u200b')
  })

  it('a date in a header, in its place when the text beside it is edited', async () => {
    const headerXml = p(run('On ') + field('DATE \\@ "yyyy"'))
    const parsed = await parseDocx(await buildDocx({ bodyXml: p(run('x')), headerXml }))
    const value = { text: '', paras: parsed.headerParas! }
    expect(hfEditText(value)).toBe('On {DATE}')
    const { runs } = applyHfText(value, 'Printed on {DATE}').paras![0]!
    expect(runs.map((r) => [r.instrField, !!r.text])).toEqual([
      [undefined, true],
      ['DATE \\@ "yyyy"', true],
    ])
  })

  it('its label in a text box and in a note, which is no text of either', async () => {
    const { blocks } = await parseDocx(
      await buildDocx({ bodyXml: p(run('To ') + field('MERGEFIELD Name')) }),
    )
    const spec = renderTextboxSpec({ paras: [{ runs: blocks[0]!.runs! }] })
    const box = DOMSerializer.renderSpec(document, spec as never).dom as HTMLElement
    expect(box.textContent).toBe('To ')
    expect(labelsIn(box)).toEqual(['«Name»'])
    const { footnotes } = await parseDocx(
      await buildDocx({
        bodyXml: p(run('Text') + '<w:r><w:footnoteReference w:id="1"/></w:r>'),
        extraRels:
          '<Relationship Id="rId40" Target="footnotes.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes"/>',
        extraParts: [
          {
            path: 'word/footnotes.xml',
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
            xml:
              '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
              `<w:footnote w:id="1">${p(run('To ') + field('MERGEFIELD Name'))}</w:footnote></w:footnotes>`,
          },
        ],
      }),
    )
    expect(footnotes[0]!.text).not.toMatch(/[«»\u200b]/)
    const row = document.createElement('div')
    appendNoteRuns(row, { ...footnotes[0]!, no: 1 }, 'footnote')
    expect(row.textContent).toContain('To «Name»')
  })
})

/** a generator that repeats its series for a seed */
function dice(seed: number) {
  let state = seed
  return (sides: number) => {
    state = (state * 48271) % 2147483647
    return state % sides
  }
}

describe('any edits around fields without a result', () => {
  const FIELDS = [
    field('MERGEFIELD Name'),
    field('MERGEFIELD Name'),
    field('REF Total'),
    simple('MERGEFIELD Surname'),
    field('CITATION Lee24'),
  ]
  const body =
    p(run('one ') + FIELDS[0] + FIELDS[1] + run(' two')) +
    p(FIELDS[2] + run(' three ') + FIELDS[3]) +
    cell(p(run('four') + FIELDS[4]))

  it.each(Array.from({ length: Number(process.env.SEEDS ?? 40) }, (_, i) => i + 1))(
    'seed %i: every letter is saved, no label and no character of ours is',
    async (seed) => {
      const roll = dice(seed)
      let expected = ''
      const ids = new Set<number>()
      let codes = 0
      const { xml } = saved(
        await editAndSave(body, (editor) => {
          editor.storage.trackChanges.enabled = seed % 2 === 0
          const { view } = editor
          /** a place in text, as often as not right at a field */
          const place = () => {
            const at = emptyAt(editor, roll(8))
            if (at >= 0) return at + roll(2)
            const max = view.state.doc.content.size
            return TextSelection.near(view.state.doc.resolve(roll(max + 1))).from
          }
          for (let step = 0; step < 14; step++) {
            view.dispatch(closeHistory(view.state.tr))
            const at = place()
            const $at = view.state.doc.resolve(at)
            const letter = String.fromCharCode(97 + step)
            const steps = [
              () => type(editor, letter, at),
              () => type(editor, letter.toUpperCase(), at, Math.min(at + 1, $at.end())),
              () => {
                const marks = view.state.doc.nodeAt(at)?.marks
                if (marks)
                  view.dispatch(view.state.tr.insert(at, editor.schema.text(letter, marks)))
              },
              () => void executeOps(editor, [{ op: 'updateFields', scope: 'REF' }]),
              () => void executeOps(editor, [{ op: 'findReplace', find: 'one', replace: 'won' }]),
              () => editor.commands.setTextSelection(at) && editor.commands.splitBlock(),
              () => editor.commands.setTextSelection($at.start()) && editor.commands.joinBackward(),
              () => {
                const copy = view.state.doc.slice($at.start(), $at.end())
                const { slice } = view.serializeForClipboard(copy)
                view.dispatch(view.state.tr.replace(at, at, slice))
              },
              () => void editor.commands.undo(),
              () =>
                editor
                  .chain()
                  .setTextSelection({ from: $at.start(), to: $at.end() })
                  .toggleMark('bold')
                  .run(),
            ]
            steps[roll(steps.length)]!()
          }
          view.state.doc.descendants((node) => {
            if (isEmptyField(node)) codes++
            if (!node.isText) return
            expected += node.text
            const own = node.marks.find((m) => /^(?:instr|ref)Field$/.test(m.type.name))
            if (own?.attrs.fieldId) ids.add(own.attrs.fieldId)
            else if (own) codes++
          })
        }),
      )
      expect(expected).not.toContain(NO_FIELD_RESULT)
      expect(textOf(xml)).toBe(expected)
      expect(xml).not.toMatch(/[«»\u200b]/)
      expect(codesOf(xml)).toHaveLength(codes + ids.size)
    },
  )
})
