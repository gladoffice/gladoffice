// SPDX-License-Identifier: Apache-2.0
// Two paragraphs that become one keep the bookmarks and comment ends of both
// (docs-source-roundtrip.md, Section breaks stay).
import { bookmarkNames, bookmarkRanges } from '@gladoffice/docs-core/editor/bookmarks'
import { listGoToItems } from '@gladoffice/docs-core/editor/goto'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { notePastedCopy } from '@gladoffice/docs-core/editor/math-clipboard'
import { moveBookmarks, ownCopy } from '@gladoffice/docs-core/editor/own-copy'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (id: number, name: string) =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`
const p = (text: string, marks = '') => `<w:p>${marks}${run(text)}</w:p>`
const named = (id: number, name: string, text: string) =>
  `<w:p><w:bookmarkStart w:id="${id}" w:name="${name}"/>${run(text)}<w:bookmarkEnd w:id="${id}"/></w:p>`
const body = p('One', mark(1, 'First')) + p('Two', mark(2, 'Second')) + p('Three')

const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const names = (editor: Editor) =>
  Object.fromEntries(
    [...bookmarkRanges(editor.state.doc)].map(([name, { from, to }]) => [
      name,
      editor.state.doc.textBetween(from, to),
    ]),
  )
const savedNames = async (act: (editor: Editor) => void) => {
  let afterEdit: Record<string, string> = {}
  const { bytes } = saved(
    await editAndSave(body, (e) => {
      act(e)
      afterEdit = names(e)
    }),
  )
  await editAndSave(bytes, (e) => {
    expect(names(e)).toEqual(afterEdit)
  })
  return afterEdit
}

describe('two paragraphs joined', () => {
  it('keep the bookmarks of both, by Backspace, Delete or a deleted selection', async () => {
    const both = { First: 'One', Second: 'Two' }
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
    ).toEqual({ First: 'O', Second: 'wo' })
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
      expect(names(editor)).toEqual(opened)
      editor.commands.undo()
      expect(names(editor)).toEqual(opened)
    })
  })

  it('keep each bookmark exactly once in any order of joins, splits, Undo and Redo', async () => {
    const words = ['One', 'Two', 'Six', 'Four']
    const marks = words.map((word, i) => p(word, mark(i + 1, `${word}Mark`))).join('')
    const expected = Object.fromEntries(words.map((word) => [word + 'Mark', word]))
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
        expect(names(editor), done.slice(-6).join(' > ')).toEqual(expected)
      }
    })
  })

  const cell = (content: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${content}</w:tc></w:tr></w:tbl><w:p/>`
  const cellText = (xml: string) =>
    xml
      .slice(0, xml.indexOf('</w:tc>'))
      .replace(/<w:bookmarkStart w:id="(\d+)" w:name="(\w+)"\/>/g, '[$1:$2]')
      .replace(/<w:bookmarkEnd w:id="(\d+)"\/>/g, '[/$1]')
      .replace(/<\/w:p>/g, '|')
      .replace(/<[^>]*>/g, '')

  it('in a table cell each keep their bookmark at its text, also after Enter', async () => {
    const act = (keys: string[]) => (editor: Editor) => {
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      for (const key of keys) press(editor, key)
    }
    const { xml } = saved(await editAndSave(cell(body), act(['Backspace', 'Enter'])))
    // the file has both at a point: the line that kept its paragraph keeps that, the new one has its text
    expect(cellText(xml)).toBe('[1:First][/1]One|[2:Second]Two[/2]|Three|')
  })

  it('in a table cell keep the bookmarks where the cell writer puts them, in any order of joins, splits, Undo and Redo', async () => {
    const words = ['One', 'Two', 'Six', 'Four']
    const whole = cell(words.map((word, i) => named(i + 1, word, word)).join(''))
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    for (let i = 0; i < 24; i++) {
      const done: string[] = []
      const { bytes, xml } = saved(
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
      expect(cellText(xml).replaceAll('|', ''), done.join(' > ')).toBe(
        '[1:One]One[/1][2:Two]Two[/2][3:Six]Six[/3][4:Four]Four[/4]',
      )
      await editAndSave(bytes, (e) => {
        expect(names(e), done.join(' > ')).toEqual(
          Object.fromEntries(words.map((word) => [word, word])),
        )
      })
    }
  })

  it('leave a bookmark with the part of its text that a drag takes elsewhere', async () => {
    await editAndSave(body, (editor) => {
      const { tr, doc } = editor.state
      const [from, to] = [after(editor, 'One', 1), after(editor, 'Two', 1)]
      tr.delete(from, to)
      const end = tr.doc.content.size - 1
      editor.view.dispatch(tr.replace(end, end, doc.slice(from, to)))
      expect(names(editor).Second).toBe('T')
    })
  })

  it('lose those of a paragraph deleted whole', async () => {
    expect(
      await savedNames((editor) => {
        const [from, to] = [after(editor, 'One'), after(editor, 'Two')]
        editor.commands.setTextSelection({ from, to })
        editor.commands.deleteSelection()
      }),
    ).toEqual({ First: 'One' })
  })

  it('stand once while Track Changes is on', async () => {
    await editAndSave(body, (editor) => {
      editor.storage.trackChanges.enabled = true
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      press(editor, 'Backspace')
      expect(names(editor)).toEqual({ First: 'One', Second: 'Two' })
    })
  })
})

const pair = named(1, 'First', 'A') + named(2, 'Second', 'BC')
const expected = { First: 'A', Second: 'BC' }
async function roundTrip(act: (e: Editor) => void, source = pair) {
  const out = saved(
    await editAndSave(source, (e) => {
      act(e)
      expect(names(e)).toEqual(expected)
    }),
  )
  expect(out.xml.match(/<w:bookmarkStart /g)).toHaveLength(2)
  expect(out.xml.match(/<w:bookmarkEnd /g)).toHaveLength(2)
  await editAndSave(out.bytes, (e) => {
    expect(names(e)).toEqual(expected)
  })
  return out.xml
}
const join = (e: Editor) => {
  e.commands.setTextSelection(after(e, 'BC', 0))
  press(e, 'Backspace')
}
const split = (e: Editor) => {
  e.commands.setTextSelection(after(e, 'BC', 1))
  press(e, 'Enter')
}
it('after a join and Enter each half has its own bookmark again, and a REF to the second shows the second', async () => {
  await loadMoreOps()
  await roundTrip(
    (e) => {
      join(e)
      expect(e.state.doc.firstChild!.textContent).toBe('ABC')
      expect(executeOps(e, [{ op: 'updateFields', scope: 'REF' }]).ok).toBe(true)
      expect(e.state.doc.lastChild!.textContent).toBe('BC')
      e.commands.setTextSelection(2)
      press(e, 'Enter')
      expect(e.state.doc.children.map((n) => n.textContent)).toEqual(['A', 'BC', 'BC'])
    },
    pair + '<w:p><w:fldSimple w:instr=" REF Second ">' + run('old') + '</w:fldSimple></w:p>',
  )
})
it('Enter inside a bookmarked paragraph leaves one bookmark over both halves, in the file too, and Go To lists it once', async () => {
  const xml = await roundTrip((e) => {
    split(e)
    expect(e.state.doc.children.slice(1).map((n) => n.attrs.bookmarks)).toEqual([null, null])
    expect(listGoToItems(e.state.doc, 'bookmark').map(({ label }) => label)).toEqual([
      'First',
      'Second',
    ])
  })
  expect(xml).toMatch(/w:name="Second".*>B<.*<\/w:p>.*>C<.*<w:bookmarkEnd w:id="2"/s)
})
it('Backspace at the start of the next line gives the bookmark back as it was', async () => {
  await roundTrip((e) => {
    split(e)
    press(e, 'Backspace')
    expect(e.state.doc.childCount).toBe(2)
  })
})
it('a tracked join and a tracked split: Accept All and Reject All keep each bookmark once, on its words', async () => {
  for (const action of [join, split])
    for (const settle of [acceptAllRevisions, rejectAllRevisions]) {
      await roundTrip((e) => {
        Object.assign(e.storage.trackChanges, { enabled: true, author: 'Ann' })
        action(e)
        expect(names(e)).toEqual(expected)
        settle(e)
        expect(e.state.doc.childCount).toBe(
          settle === rejectAllRevisions ? 2 : action === join ? 1 : 3,
        )
      })
    }
})

it('with Track Changes on, words typed over a paragraph break leave each bookmark its own words', async () => {
  const track = (e: Editor) => Object.assign(e.storage.trackChanges, { enabled: true })
  const typeOver = (e: Editor, from: number, to: number, text: string) => {
    e.commands.setTextSelection({ from, to })
    e.view.dispatch(e.state.tr.insertText(text))
  }
  const whole = { First: 'Alpha', Second: 'Bravo' }
  const cases: [(e: Editor) => void, Record<string, string>][] = [
    // the break alone
    [(e) => typeOver(e, after(e, 'Alpha'), after(e, 'Bravo', 0), ' '), whole],
    [
      (e) => typeOver(e, after(e, 'Alpha', 2), after(e, 'Bravo', 2), 'Q'),
      { First: 'Al', Second: 'avo' },
    ],
    // a paragraph of one's own before the second, blank or not, which goes for good
    ...['', 'own'].map((own): [(e: Editor) => void, Record<string, string>] => [
      (e) => {
        e.commands.setTextSelection(after(e, 'Alpha'))
        press(e, 'Enter')
        if (own) e.view.dispatch(e.state.tr.insertText(own))
        const from = e.state.selection.from - (own ? 1 : 0)
        typeOver(e, from, after(e, 'Bravo'), 'Q')
      },
      { First: 'Alpha' },
    ]),
  ]
  // a third paragraph the selection ends in
  cases.push([
    (e) => {
      e.commands.setTextSelection(after(e, 'Alpha'))
      press(e, 'Enter')
      typeOver(e, e.state.selection.from, after(e, 'Tail', 2), 'Q')
    },
    { First: 'Alpha' },
  ])
  for (const tail of ['', p('Tail')])
    for (const [i, [act, accepted]] of cases.slice(0, tail ? undefined : -1).entries())
      for (const settle of [acceptAllRevisions, rejectAllRevisions]) {
        const expected = settle === rejectAllRevisions ? whole : accepted
        const { bytes } = saved(
          await editAndSave(
            named(1, 'First', 'Alpha') + named(2, 'Second', 'Bravo') + tail,
            (e) => {
              track(e)
              act(e)
              settle(e)
              expect(names(e), `case ${i}, ${settle.name}`).toEqual(expected)
            },
          ),
        )
        await editAndSave(bytes, (e) => {
          expect(names(e)).toEqual(expected)
        })
      }
})

it('Undo and Redo of joins, splits, cuts and pastes keep each bookmark on its words', async () => {
  const words = ['ab', 'cd', 'ef', 'gh', 'ij']
  const file = words.map((word, i) => named(i + 1, word, word)).join('') + p('here')
  let seed = 41
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const opened = Object.fromEntries(words.map((word) => [word, word]))
  for (const tracked of [false, true]) {
    for (let start = 0; start < 100; start += 50) {
      const { bytes } = saved(
        await editAndSave(file, (e) => {
          Object.assign(e.storage.trackChanges, { enabled: tracked, author: 'Ann' })
          const original = e.state
          for (let i = start; i < start + 50; i++) {
            let expected = { ...opened }
            const check = () => {
              const { doc } = e.state
              expect(names(e), `sequence ${i}, tracked=${tracked}`).toEqual(expected)
              const held: string[] = []
              doc.descendants((n) => {
                if (n.isTextblock) held.push(...bookmarkNames(n))
              })
              for (const name of held) expect(held.filter((x) => x === name)).toHaveLength(1)
              doc.descendants((n) => {
                if (n.isInline)
                  for (const name of bookmarkNames(n)) expect(held).not.toContain(name)
              })
            }
            const history: Record<string, string>[] = []
            const step = (act: () => void) => {
              e.view.dispatch(closeHistory(e.state.tr))
              act()
              check()
              history.push({ ...expected })
            }
            const moved = words[random(5)]!
            const rest = words.filter((w) => w !== moved)
            const shortened = rest[random(4)]!
            const offset = random(2)
            step(() => {
              const at = after(e, shortened, offset)
              e.commands.deleteRange({ from: at, to: at + 1 })
              if (!tracked) expected[shortened] = shortened[1 - offset]!
            })
            for (let j = 0; j < 3; j++) {
              const { doc } = e.state
              const choices: number[] = []
              const split = !!random(2)
              doc.forEach((node, pos) => {
                if (node.textContent.includes('here')) return
                if (split) {
                  if (node.textContent.includes(moved)) return
                  choices.push(pos + 1 + random(node.content.size + 1))
                } else if (pos && !doc.resolve(pos).nodeBefore!.attrs.paraMarkDel) choices.push(pos)
              })
              if (choices.length)
                step(() => {
                  const at = choices[random(choices.length)]!
                  e.view.dispatch(split ? e.state.tr.split(at) : e.state.tr.join(at))
                })
            }
            e.commands.setTextSelection({ from: after(e, moved, 0), to: after(e, moved) })
            const { dom } = e.view.serializeForClipboard(e.state.selection.content())
            step(() => {
              e.commands.deleteSelection()
              if (!tracked) {
                if (e.state.selection.$from.parent.content.size) delete expected[moved]
                else expected[moved] = ''
              }
            })
            e.commands.setTextSelection(after(e, 'here', random(5)))
            notePastedCopy(dom.innerHTML, e.view)
            const slice = ownCopy(e.view, () => null, tracked)!
            step(() => {
              const { tr, selection } = e.state
              tr.replaceSelection(slice)
              moveBookmarks(tr, slice.content, tr.mapping.map(selection.from, -1))
              e.view.dispatch(tr.setMeta('paste', true))
              expected[moved] = moved
            })
            const back = () => {
              for (let k = history.length - 1; k >= 0; k--) {
                expect(e.commands.undo()).toBe(true)
                expected = history[k - 1] ?? opened
                check()
              }
              expect(e.state.doc.eq(original.doc)).toBe(true)
            }
            back()
            for (const want of history) {
              expect(e.commands.redo()).toBe(true)
              expected = want
              check()
            }
            if (tracked) {
              rejectAllRevisions(e)
              expect(names(e)).toEqual(opened)
            }
            e.view.updateState(original)
          }
        }),
      )
      await editAndSave(bytes, (e) => {
        expect(names(e)).toEqual(opened)
      })
    }
  }
}, 120000)
