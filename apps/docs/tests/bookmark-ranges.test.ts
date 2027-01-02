// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import InsertDialog from '../src/web-svelte/InsertDialog.svelte'
import { bookmarkRanges } from '@gladoffice/docs-core/editor/bookmarks'
import { newBookmark } from '@gladoffice/docs-core/editor/new-bookmark'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { docxToGladdoc, gladdocToDocx } from '@gladoffice/gladdoc'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { listGoToItems } from '@gladoffice/docs-core/editor/goto'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { notePastedCopy } from '@gladoffice/docs-core/editor/math-clipboard'
import { ownCopy } from '@gladoffice/docs-core/editor/own-copy'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'
import { p, table } from './helpers/cell-file'
import { notesPart } from './helpers/notes'

beforeAll(() => loadMoreOps())
const start = (id = 7, name = 'Price') => `<w:bookmarkStart w:id="${id}" w:name="${name}"/>`
const end = (id = 7) => `<w:bookmarkEnd w:id="${id}"/>`
const word = start() + run('gross') + end()
const line = p(run('a ') + word + run(' value'))
const three =
  p(run('a ') + start() + run('first')) + p(run('middle')) + p(run('last') + end() + run(' value'))
const bold = (editor: Editor) => {
  editor.chain().selectAll().setMark('bold').run()
}
const type = (e: Editor, at: number) => e.view.dispatch(e.state.tr.insertText('X', at))
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[`word/${name}.xml`]!)
function shown(xml: string) {
  return xml
    .replace(/<w:bookmarkStart [^>]*w:name="([^"]*)"[^>]*>/g, '[$1:')
    .replace(/<w:bookmarkEnd [^>]*>/g, ']')
    .replace(/<[^>]*>/g, '')
}

it('bold on a line keeps the bookmarks inside it at their words', async () => {
  const { xml, bytes } = saved(
    await editAndSave(
      p(run('a ') + word + run(' and ') + start(9, '_Net') + run('net') + end(9) + run(' value')),
      bold,
    ),
  )
  expect(xml).toMatch(/<w:b[ />]/)
  expect(shown(xml)).toBe('a [Price:gross] and [_Net:net] value')
  expect(xml).toContain(end(9))
  expect(shown(part(gladdocToDocx(docxToGladdoc(bytes)), 'document'))).toBe(shown(xml))
})
describe('a bookmark on a caption', () => {
  const field = (instr: string, result: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
  const number = run('Figure ') + field('SEQ Figure \\* ARABIC', '7')
  const reference = p(run('See ') + field('REF Price', 'old'))
  const update = (e: Editor) =>
    expect(executeOps(e, [{ op: 'updateFields', scope: 'REF' }]).ok).toBe(true)
  const withoutCodes = (xml: string) => shown(xml.replace(/<w:instrText.*?<\/w:instrText>/g, ''))

  it('of the file, words included, stays round all of it, and a reference shows all of it', async () => {
    const body = p(start() + number + run(' Prices') + end()) + reference
    const { xml } = saved(
      await editAndSave(body, (e) => {
        type(e, 3)
        update(e)
      }),
    )
    expect(withoutCodes(xml)).toBe('[Price:FiXgure 7 Prices]See FiXgure 7 Prices')
  })

  it.each([
    ['is all of the caption', run('Figure ') + field('SEQ Figure', '7')],
    [
      'has no result yet',
      run('Figure ') + field('SEQ Figure', '').replace(/<w:r><w:t.*?<\/w:r>/, ''),
    ],
  ])('made here stays round label and number when that %s', async (_name, caption) => {
    const { xml } = saved(
      await editAndSave(p(caption) + reference, (e) => {
        const { tr } = e.state
        newBookmark(tr, 4, 4, 'Price')
        e.view.dispatch(tr)
        e.view.dispatch(e.state.tr.insertText(' Prices', e.state.doc.child(0).nodeSize - 1))
        expect(executeOps(e, [{ op: 'updateFields' }]).ok).toBe(true)
      }),
    )
    expect(withoutCodes(xml)).toMatch(/^\[Price:Figure (\d)\] PricesSee Figure \1$/)
  })

  it.each(['the caret', 'the assistant'])(
    'made here by %s is round its label and number, and stays there',
    async (by) => {
      const { xml } = saved(
        await editAndSave(p(number + run(' Prices')) + reference, (e) => {
          if (by === 'the caret') {
            const { tr } = e.state
            newBookmark(tr, 4, 4, 'Price')
            e.view.dispatch(tr)
          } else
            expect(
              executeOps(e, [
                { op: 'insertBookmark', target: { blockIndexes: [0] }, name: 'Price' },
              ]).ok,
            ).toBe(true)
          type(e, e.state.doc.child(0).nodeSize - 1)
          update(e)
        }),
      )
      expect(withoutCodes(xml)).toBe('[Price:Figure 7] PricesXSee Figure 7')
    },
  )
})

it('typing in, before and after a bookmark over a part of a line keeps its ends', async () => {
  const { xml } = saved(
    await editAndSave(line, (e) => {
      for (const offset of [5, 2, 0]) type(e, 3 + offset)
    }),
  )
  expect(shown(xml)).toBe('a X[Price:grXoss]X value')
})
it('typing in the first, a middle and the last paragraph of a bookmark over three paragraphs changes nothing else of the file', async () => {
  const bytes = await buildDocx({ bodyXml: three })
  for (const text of ['first', 'middle', 'last']) {
    const out = saved(await editAndSave(bytes, (e) => type(e, after(e, text, 2))))
    const files = (file: Uint8Array) =>
      Object.fromEntries(
        Object.entries(unzipSync(file))
          .filter(([name]) => !name.endsWith('/'))
          .map(([name, data]) => [name, strFromU8(data)]),
      )
    const before = files(bytes)
    before['word/document.xml'] = part(bytes, 'document').replace(
      text,
      text.slice(0, 2) + 'X' + text.slice(2),
    )
    expect(files(out.bytes)).toEqual(before)
  }
})
it('a join of the last two paragraphs of a bookmark keeps its end at its word', async () => {
  const { xml } = saved(
    await editAndSave(three, (e) => {
      e.commands.deleteRange({ from: after(e, 'middle'), to: after(e, 'last', 0) })
    }),
  )
  expect(shown(xml)).toBe('a [Price:firstmiddlelast] value')
  expect(xml).toContain(end())
  expect(xml.match(/<w:p[ >]/g)).toHaveLength(2)
})
it('Reject All and Undo give a bookmark over a part of a line its ends back', async () => {
  for (const track of [false, true]) {
    const { xml } = saved(
      await editAndSave(line, (e) => {
        Object.assign(e.storage.trackChanges, { enabled: track, author: 'Ann' })
        e.commands.deleteRange({ from: 3, to: 8 })
        if (track) rejectAllRevisions(e)
        else e.commands.undo()
      }),
    )
    expect(shown(xml)).toBe(shown(line))
  }
})
it('REF to a part of a line shows that part, and Go To leads there', async () => {
  for (const [source, result] of [
    [line, 'gross'],
    [three, 'first middle last'],
  ] as const) {
    const { xml } = saved(
      await editAndSave(
        source + p('<w:fldSimple w:instr=" REF Price ">' + run('old') + '</w:fldSimple>'),
        (e) => {
          expect(listGoToItems(e.state.doc, 'bookmark')).toEqual([{ pos: 3, label: 'Price' }])
          expect(e.view.dom.querySelector('[data-bookmarks~=Price]')?.textContent).toBe(
            result.split(' ')[0],
          )
          expect(executeOps(e, [{ op: 'updateFields', scope: 'REF' }]).ok).toBe(true)
        },
      ),
    )
    expect(shown(xml)).toBe(shown(source) + result)
  }
})
it('a cut word takes its bookmark along, a copy leaves it', async () => {
  for (const cut of [true, false]) {
    const { xml } = saved(
      await editAndSave(line + p(run('here ')), (e) => {
        e.commands.setTextSelection({ from: 3, to: 8 })
        const { dom } = e.view.serializeForClipboard(e.state.selection.content())
        if (cut) e.commands.deleteSelection()
        e.commands.setTextSelection(after(e, 'here '))
        notePastedCopy(dom.innerHTML, e.view)
        const slice = ownCopy(e.view, () => null, false)!
        e.view.dispatch(e.state.tr.replaceSelection(slice))
      }),
    )
    expect(shown(xml)).toBe(cut ? 'a  valuehere [Price:gross]' : 'a [Price:gross] valuehere gross')
    expect(xml).toContain(end())
  }
})
it('an unedited document with overlapping and nested bookmarks saves byte-identical', async () => {
  const bytes = await buildDocx({
    bodyXml: p(
      run('a') +
        start() +
        start(8, '_Inner') +
        run('b') +
        start(9, 'Other') +
        run('c') +
        end(8) +
        end() +
        run('d') +
        end(9),
    ),
  })
  expect(saved(await editAndSave(bytes, () => {})).bytes).toEqual(bytes)
})
it('in a table cell, a header and a footnote a bookmark over a word stays at the word when the line is made bold', async () => {
  const notes = notesPart('footnote', [2])
  notes.extraParts[0]!.xml = notes.extraParts[0]!.xml.replace(
    p('<w:r><w:t>note 2</w:t></w:r>'),
    line,
  )
  const { bytes, xml } = saved(
    await editAndSave(
      {
        ...notes,
        bodyXml: table(line) + p(run('note') + '<w:r><w:footnoteReference w:id="2"/></w:r>'),
        headerXml: line,
      },
      (e, doc) => {
        bold(e)
        const handle = mountHfEditor(document.createElement('div'), {
          value: { text: '', paras: doc.headerParas! },
          pageNo: '1',
          pageTotal: '1',
          spellcheck: false,
          onCommit: () => {},
          onExit: () => {},
        })
        bold(handle.editor)
        const header = handle.changed()!
        handle.discard()
        return { header, footnotes: doc.footnotes }
      },
    ),
  )
  for (const edited of [xml, part(bytes, 'header1')]) {
    expect(edited).toMatch(/<w:b[ />]/)
    expect(shown(edited)).toContain(shown(line))
  }
  // Notes have a plain-text dialog. Bold applies to the referring line.
  expect(part(bytes, 'footnotes')).toContain(line)
})

it('in a table cell a bookmark at a point or inside a field stays there when the cell is made bold', async () => {
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const author =
    char('begin') +
    '<w:r><w:instrText xml:space="preserve"> AUTHOR </w:instrText></w:r>' +
    char('separate') +
    start(8, 'Who') +
    run('Ann') +
    end(8) +
    char('end')
  const cells =
    p(run('a ') + start() + end() + run('value')) +
    p(run('by ') + author + run(' today')) +
    p(start(9, 'Whole') + run('all') + end(9))
  const { xml } = saved(await editAndSave(table(cells), bold))
  expect(xml).toMatch(/<w:b[ />]/)
  expect(shown(xml)).toContain('a [Price:]value')
  expect(shown(xml)).toContain('[Who:Ann] today')
  expect(shown(xml)).toContain('[Whole:all]')
})

it('removing a range leaves the overlapping bookmark and its text alone', async () => {
  const body = p(
    run('a') + start() + run('b') + start(8, 'Net') + run('c') + end() + run('d') + end(8),
  )
  const { xml } = saved(
    await editAndSave(body, (e) => {
      expect(executeOps(e, [{ op: 'deleteBookmark', name: 'Price' }]).ok).toBe(true)
    }),
  )
  expect(shown(xml)).toBe('ab[Net:cd]')
  expect(xml).toContain(end(8))
})
it('typing just outside the last piece of a bookmark stays outside it', async () => {
  const { xml } = saved(await editAndSave(three, (e) => type(e, after(e, 'last'))))
  expect(shown(xml)).toBe('a [Price:firstmiddlelast]X value')
})
it('deleting all the bookmarked text removes both ends', async () => {
  const { xml } = saved(
    await editAndSave(line, (e) => {
      e.commands.deleteRange({ from: 3, to: 8 })
    }),
  )
  expect(shown(xml)).toBe('a  value')
})

it('a tab stop does not turn a whole paragraph bookmark into a word bookmark', async () => {
  const tabs = '<w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>'
  const { xml } = saved(
    await editAndSave(p(tabs + word), (e) => {
      expect(e.state.doc.firstChild!.attrs.bookmarks).toEqual(['Price'])
      type(e, 1)
    }),
  )
  expect(shown(xml)).toContain('gross')
  expect(xml).toContain(end())
})

it('formatting both ends writes one pair and leaves an overlapping point in place', async () => {
  const body = three.replace(run('middle'), start(8, 'Point') + end(8) + run('middle'))
  const { xml } = saved(await editAndSave(body, bold))
  expect(shown(xml)).toBe('a [Price:first[Point:]middlelast] value')
  expect(xml).toContain(start())
  expect(xml).toContain(end())
})

it('pasted HTML cannot add a bookmark', async () => {
  const { xml } = saved(
    await editAndSave(p(run('one')), (e) => {
      e.view.pasteHTML(
        '<span data-bookmark-names="Price" data-bookmarks="Price">two</span>',
        new Event('paste') as ClipboardEvent,
      )
    }),
  )
  expect(shown(xml)).toBe('twoone')
})

it('a Paste link source stays a pair of atoms beside a text bookmark', async () => {
  const body = p(run('a ') + start(8, 'LinkSource1') + run('linked') + end(8) + run(' and ') + word)
  const { xml } = saved(
    await editAndSave(body, (e) => {
      expect(
        e.state.doc.firstChild!.children.filter((n) => n.type.name === 'docXeMark'),
      ).toHaveLength(2)
      bold(e)
    }),
  )
  expect(shown(xml)).toBe('a [LinkSource1:linked] and [Price:gross]')
})

it('Clear Formatting and Format Painter keep the original bookmark on its word', async () => {
  const { clearFormatting } = await import('@gladoffice/docs-core/editor/caret-marks')
  const { applyPainterFormat, pickUpPainterFormat } =
    await import('@gladoffice/docs-core/editor/format-painter')
  const { xml } = saved(
    await editAndSave(line, (e) => {
      e.chain().setTextSelection({ from: 3, to: 8 }).setMark('bold').run()
      const brush = pickUpPainterFormat(e)!
      clearFormatting(e)
      applyPainterFormat(e, brush, 9, 14, null)
    }),
  )
  expect(shown(xml)).toBe(shown(line))
  expect(xml).toMatch(/<w:b[ />].*value/)
})

function tryBookmark(editor: Editor) {
  const target = document.body.appendChild(document.createElement('div'))
  const dialog = mount(InsertDialog, {
    target,
    props: { editor, kind: 'bookmark', lang: 'en', onClose: () => {} },
  })
  flushSync()
  const input = target.querySelector('input')!
  input.value = 'Fruit'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  target.querySelector<HTMLButtonElement>('.modal-row button')!.click()
  flushSync()
  const preview = target.querySelector('.bookmark-preview')?.textContent
  const error = target.querySelector('[role="alert"]')?.textContent
  void unmount(dialog)
  target.remove()
  return { preview, error }
}

it('with a table selected, Add Bookmark asks for a cursor in a paragraph', async () => {
  const { xml } = saved(
    await editAndSave(table(p(run('Fruit'))) + p(), (editor) => {
      editor.commands.setNodeSelection(0)
      expect(tryBookmark(editor).error).toBe('Place the cursor in a body paragraph first')
    }),
  )
  expect(xml).not.toContain('w:bookmark')
})

it('a bookmark set on selected words is saved round them', async () => {
  for (const across of [false, true]) {
    const body = p(run('a green apple')) + p(run('and pears here'))
    const expected = across ? 'green apple and pears' : 'green'
    const { xml, bytes } = saved(
      await editAndSave(body, (editor) => {
        editor.commands.setTextSelection({ from: 3, to: after(editor, across ? 'pears' : 'green') })
        expect(tryBookmark(editor).preview).toBe(expected)
      }),
    )
    expect(shown(xml)).toBe(
      across ? 'a [Fruit:green appleand pears] here' : 'a [Fruit:green] appleand pears here',
    )
    await editAndSave(bytes, (e) => {
      const { from, to } = bookmarkRanges(e.state.doc).get('Fruit')!
      expect(e.state.doc.textBetween(from, to, ' ')).toBe(expected)
    })
  }
})

it('insertBookmark with text bookmarks those words', async () => {
  const { xml, bytes } = saved(
    await editAndSave(p(run('one two one.')), (e) => {
      const op = { op: 'insertBookmark', target: { blockIndexes: [0] }, name: 'Last', text: 'one' }
      expect(executeOps(e, [{ ...op, occurrence: 2 }]).ok).toBe(true)
    }),
  )
  expect(shown(xml)).toBe('one two [Last:one].')
  await editAndSave(bytes, (e) => {
    expect(listGoToItems(e.state.doc, 'bookmark')).toEqual([{ pos: 9, label: 'Last' }])
  })
})

it('a heading typed anew keeps its hidden bookmark', async () => {
  const heading = p(
    '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' + start(7, '_Toc7') + run('Title') + end(),
  )
  for (const text of ['New', '']) {
    const { xml } = saved(
      await editAndSave(heading, (e) => {
        e.commands.setTextSelection(3)
        e.commands.splitBlock()
        e.view.dispatch(e.state.tr.join(4))
        e.view.dispatch(e.state.tr.insertText(text, 1, 6))
        if (!text) expect(e.state.doc.firstChild!.attrs.hiddenBookmarks).toEqual(['_Toc7'])
      }),
    )
    expect(shown(xml)).toBe('[_Toc7:' + text + ']')
  }
})

it('typing over a bookmarked word removes the bookmark with the word', async () => {
  const { xml } = saved(
    await editAndSave(line, (e) => {
      e.commands.setTextSelection({ from: 3, to: 8 })
      e.view.dispatch(e.state.tr.insertText('net'))
    }),
  )
  expect(shown(xml)).toBe('a net value')
})
