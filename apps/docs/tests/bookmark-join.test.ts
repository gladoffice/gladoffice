// SPDX-License-Identifier: Apache-2.0
// Two paragraphs that become one keep the bookmarks and comment ends of both
// (docs-source-roundtrip.md, Section breaks stay).
import { docxBookmarkRange, parseDocx } from '@gladoffice/docx-engine'
import { pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (id: number, name: string) =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`
const p = (text: string, marks = '') => `<w:p>${marks}${run(text)}</w:p>`
const body = p('One', mark(1, 'First')) + p('Two', mark(2, 'Second')) + p('Three')

const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const names = (editor: Editor) =>
  editor.state.doc.children.map(({ textContent, attrs }) => [textContent, attrs.bookmarks])
const savedNames = async (act: (editor: Editor) => void) => {
  const { bytes } = saved(await editAndSave(body, act))
  return (await parseDocx(bytes)).blocks.slice(0, 2).map(({ bookmarks }) => bookmarks ?? [])
}

describe('two paragraphs joined', () => {
  it('keep the end of a bookmark that starts in an earlier paragraph', async () => {
    const start = '<w:bookmarkStart w:id="7" w:name="Range"/>'
    const end = '<w:bookmarkEnd w:id="7"/>'
    const body = p('One', start) + p('Two') + `<w:p>${run('Three')}${end}</w:p>` + p('Four')
    const { bytes } = saved(
      await editAndSave(body, (editor) => {
        editor.commands.setTextSelection(after(editor, 'Three', 0))
        press(editor, 'Backspace')
      }),
    )
    const range = await docxBookmarkRange(bytes, 'Range')
    const { blocks } = await parseDocx(range!.bytes)
    const text = blocks.filter((b) => !b.hidden).map((b) => b.runs!.map((r) => r.text).join(''))
    expect(text).toEqual(['One', 'TwoThree'])
  })

  it('keep the bookmarks of both, by Backspace, Delete or a deleted selection', async () => {
    const both = [['First', 'Second'], []]
    expect(
      await savedNames((editor) => {
        editor.commands.setTextSelection(after(editor, 'Two', 0))
        expect(press(editor, 'Backspace')).toBe(true)
      }),
    ).toEqual(both)
    expect(
      await savedNames((editor) => {
        editor.commands.setTextSelection(after(editor, 'One'))
        expect(press(editor, 'Delete')).toBe(true)
      }),
    ).toEqual(both)
    expect(
      await savedNames((editor) => {
        const [from, to] = [after(editor, 'One', 1), after(editor, 'Two', 1)]
        editor.commands.setTextSelection({ from, to })
        editor.commands.deleteSelection()
      }),
    ).toEqual(both)
  })

  it('the second half of a split paragraph joined to the end of a section writes them once', async () => {
    const end = '<w:pPr><w:sectPr/></w:pPr>'
    const section = p('One', mark(1, 'First')) + p('Two', end + mark(2, 'Second')) + p('Three')
    const { xml } = saved(
      await editAndSave(section, (editor) => {
        editor.commands.setTextSelection(after(editor, 'One', 1))
        press(editor, 'Enter')
        editor.commands.setTextSelection(after(editor, 'Two', 0))
        press(editor, 'Backspace')
        expect(editor.state.doc.children.map((node) => node.textContent)).toEqual([
          'O',
          'neTwo',
          'Three',
        ])
      }),
    )
    const names = [...xml.matchAll(/w:name="(\w+)"/g)].map(([, name]) => name)
    expect(names).toEqual(['First', 'Second'])
  })

  it('have them once, and apart again after Undo', async () => {
    await editAndSave(body, (editor) => {
      const opened = names(editor)
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      press(editor, 'Backspace')
      expect(names(editor)[0]).toEqual(['OneTwo', ['First', 'Second']])
      editor.commands.undo()
      expect(names(editor)).toEqual(opened)
    })
  })

  it('keep each bookmark exactly once in any order of joins, splits, Undo and Redo', async () => {
    const words = ['One', 'Two', 'Six', 'Four']
    const marks = words.map((word, i) => p(word, mark(i + 1, `${word}Mark`))).join('')
    const { blocks } = await parseDocx(await buildDocx({ bodyXml: marks }))
    const names = words.map((word) => `${word}Mark`).sort()
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    await editAndSave(marks, (editor) => {
      const done: string[] = []
      for (let step = 0; step < 400; step++) {
        const { doc } = editor.state
        const at = random(doc.childCount)
        const start = doc.children.slice(0, at).reduce((sum, { nodeSize }) => sum + nodeSize, 1)
        const kind = random(6)
        if (kind < 2 && at > 0) {
          editor.commands.setTextSelection(start)
          press(editor, 'Backspace')
        } else if (kind < 4 && doc.childCount < 8) {
          editor.commands.setTextSelection(start + random(doc.child(at).content.size + 1))
          press(editor, 'Enter')
        } else if (kind === 4) editor.commands.undo()
        else if (kind === 5) editor.commands.redo()
        done.push(editor.state.doc.children.map(({ textContent }) => textContent).join('|'))
        const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as never, blocks)
        const held = saveBlocks.flatMap((block) =>
          block.kind === 'generated'
            ? (block.block.bookmarks ?? [])
            : block.kind === 'original'
              ? (blocks.find(({ docxIndex }) => docxIndex === block.docxIndex)?.bookmarks ?? [])
              : [],
        )
        expect(held.sort(), done.slice(-6).join(' > ')).toEqual(names)
      }
    })
  })

  const cell = (content: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${content}</w:tc></w:tr></w:tbl><w:p/>`
  /** the saved cell, paragraph by paragraph: its text, with each bookmark's name where it begins */
  const cellText = (xml: string) =>
    [...xml.slice(0, xml.indexOf('</w:tc>')).matchAll(/<w:p[ >].*?<\/w:p>/g)].map(([one]) =>
      one.replace(/<w:bookmarkStart [^>]*w:name="(\w+)"[^>]*>/g, '[$1]').replace(/<[^>]*>/g, ''),
    )

  it('in a table cell each keep their bookmark at its text, also after Enter', async () => {
    const act = (keys: string[]) => (editor: Editor) => {
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      for (const key of keys) press(editor, key)
    }
    const { xml } = saved(await editAndSave(cell(body), act(['Backspace', 'Enter'])))
    expect(cellText(xml)).toEqual(['[First]One', '[Second]Two', 'Three'])
  })

  // what random keys gave before a join in the body took bookmarks in: a cell needs no such help
  const KEPT = [
    '[One]One[Two]Two|[Six]Six|[Four]Four',
    '[One]O[Two]||neTwo|[Six]Six[Four]Four',
    '[One]One[Two]|||Two|[Six]Six|[Four]F|our',
    '[One]One[Two][Six][Four]||TwoSixFour',
    '|[One]On|e|[Two]Two|[Six]Six[Four]Four',
    '[One]One[Two]Two|[Six]Six|||[Four]Four',
    '[One]O[Two]|||neTwo||[Six]Six|[Four]Four',
    '|[One]One|[Two]Two[Six]Six|[Four]Four',
    '|[One]O|ne|[Two]Two[Six]Six[Four]Four',
    '[One]One||[Two]Two[Six]Six[Four]Four',
    '[One]O|ne|[Two]Two|[Six]Six|[Four]Four|',
    '|[One]On||e|[Two]Two[Six]Six|[Four]Four',
    '[One]One[Two]TwoS||[Six]ix||[Four]F|our',
    '[One]One||[Two]Two[Six]Six|[Four]F|our',
    '[One]On[Two][Six]|e|TwoSi||x||[Four]Four',
    '[One]One[Two]Two[Six]Six|[Four]Fou|r|||',
    '|[One]O|n||e||[Two]Two|[Six]Six[Four]Four',
    '|[One]One[Two]Two[Six]Six[Four]Fou||r',
    '[One]One|[Two]Two||[Six]S|i|x|[Four]Fo|u|r',
    '[One]O|ne|[Two]Two[Six]|Six|[Four]Four',
    '[One]On|e|[Two]Tw|o|[Six]S[Four]|ixFour',
    '|[One]On|e|[Two]Two|[Six]Si|x|[Four]Four',
    '|[One]One[Two]|Two|[Six]Si|x|[Four]Four|',
    '||[One]One|[Two]T|wo|[Six]Six|[Four]Four',
  ]

  it('in a table cell keep the bookmarks where the cell writer puts them, in any order of joins, splits, Undo and Redo', async () => {
    const words = ['One', 'Two', 'Six', 'Four']
    const whole = cell(words.map((word, i) => p(word, mark(i + 1, word))).join(''))
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    for (const kept of KEPT) {
      const done: string[] = []
      const { xml } = saved(
        await editAndSave(whole, (editor) => {
          for (let step = 0; step < 10; step++) {
            const starts: [number, string][] = []
            editor.state.doc.firstChild!.descendants((node, pos) => {
              if (node.isTextblock) starts.push([pos + 2, node.textContent])
            })
            const at = random(starts.length)
            const kind = random(6)
            if (kind < 2 && at > 0) {
              editor.commands.setTextSelection(starts[at]![0])
              press(editor, 'Backspace')
            } else if (kind < 4) {
              const [start, text] = starts[at]!
              // mostly where a word begins, as after a join
              const word = text.search(/(?<=.)[OTSF]/)
              const inside = word > 0 && random(3) ? word : random(text.length + 1)
              editor.commands.setTextSelection(start + inside)
              press(editor, 'Enter')
            } else if (kind === 4) editor.commands.undo()
            else if (kind === 5) editor.commands.redo()
            const shown: string[] = []
            editor.state.doc.firstChild!.descendants((node) => {
              if (node.isTextblock) shown.push(node.textContent)
            })
            done.push(shown.join('|'))
          }
        }),
      )
      expect(cellText(xml).join('|'), done.join(' > ')).toBe(kept)
    }
  })

  it('leave a bookmark with the part of its text that a drag takes elsewhere', async () => {
    await editAndSave(body, (editor) => {
      const { tr, doc } = editor.state
      const [from, to] = [after(editor, 'One', 1), after(editor, 'Two', 1)]
      tr.delete(from, to)
      const end = tr.doc.content.size - 1
      editor.view.dispatch(tr.replace(end, end, doc.slice(from, to)))
      const all = names(editor).flatMap(([, held]) => held ?? [])
      expect(all.filter((name) => name === 'Second')).toHaveLength(1)
    })
  })

  it('lose those of a paragraph deleted whole', async () => {
    expect(
      await savedNames((editor) => {
        const [from, to] = [after(editor, 'One'), after(editor, 'Two')]
        editor.commands.setTextSelection({ from, to })
        editor.commands.deleteSelection()
      }),
    ).toEqual([['First'], []])
  })

  it('stand once while Track Changes is on', async () => {
    await editAndSave(body, (editor) => {
      editor.storage.trackChanges.enabled = true
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      press(editor, 'Backspace')
      expect(names(editor).flatMap(([, held]) => held ?? [])).toEqual(['First', 'Second'])
    })
  })
})
