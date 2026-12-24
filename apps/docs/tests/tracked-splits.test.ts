// SPDX-License-Identifier: Apache-2.0
// Track Changes over paragraph splits and joins in an opened file (docs-word-fidelity.md, 10,
// Splits and joins while tracking): real docxIndex values, saved, reopened and settled.
import {
  acceptAllRevisions,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (text: string, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${run(text)}</w:p>`
const BODY = p('Alpha one.') + p('Beta two.', '<w:jc w:val="center"/>') + p('Tail')
const BEFORE = ['Alpha one.', 'Beta two.', 'Tail']

const track = (editor: Editor) => {
  editor.storage.trackChanges.enabled = true
  editor.storage.trackChanges.author = 'Me'
}
const caret = (editor: Editor, text: string, offset?: number) =>
  editor.commands.setTextSelection(after(editor, text, offset))
const select = (editor: Editor, from: string, to: string) =>
  editor.commands.setTextSelection({ from: after(editor, from, 0), to: after(editor, to) })
const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const lines = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((node) => out.push(node.textContent))
  return out
}

/** `edit` recorded in `body`, saved and reopened; all accepted, then all rejected, both live
 * and in the reopened file */
async function outcomes(body: string, edit: (editor: Editor) => void) {
  const recorded = (editor: Editor) => {
    track(editor)
    edit(editor)
  }
  const written = saved(await editAndSave(body, recorded))
  const settled = async (settle: (editor: Editor) => void) => {
    let live: string[] = []
    await editAndSave(body, (editor) => {
      recorded(editor)
      settle(editor)
      expect(collectRevisions(editor.state.doc)).toEqual([])
      live = lines(editor)
    })
    const again = saved(
      await editAndSave(written.xml.slice('<w:body>'.length), (editor) => {
        settle(editor)
        expect(lines(editor)).toEqual(live)
      }),
    )
    expect(again.xml).not.toMatch(/<w:(?:ins|del)\b/)
    return { lines: live, xml: again.xml }
  }
  return {
    xml: written.xml,
    accepted: await settled(acceptAllRevisions),
    rejected: await settled(rejectAllRevisions),
  }
}

describe('Enter while tracking', () => {
  it('at the end of a paragraph, then typing, keeps the paragraph once', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta two.')
      press(editor, 'Enter')
      editor.commands.insertContent('new')
    })
    expect(xml).not.toContain('<w:del')
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta two.', 'new', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('at the start of a paragraph inserts an empty one, and the paragraph keeps its properties', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta', 0)
      press(editor, 'Enter')
    })
    expect(accepted.lines).toEqual(['Alpha one.', '', 'Beta two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
    expect(rejected.xml).toContain('<w:jc w:val="center"/>')
  })

  it('inside a paragraph loses and repeats no text', async () => {
    const { xml, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta')
      press(editor, 'Enter')
    })
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
    expect(rejected.lines).toEqual(['Alpha one.', 'Beta', ' two.', 'Tail'])
  })

  it('inside, at the start and at the end of a list item loses no text on Reject All', async () => {
    const item = (text: string) =>
      p(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    const body = item('Item one') + item('Item two') + p('Tail')
    for (const [offset, left] of [
      [4, ['Item', ' one', 'Item two', 'Tail']],
      [0, ['Item one', 'Item two', 'Tail']],
      [8, ['Item one', 'Item two', 'Tail']],
    ] as const) {
      const { rejected, xml } = await outcomes(body, (editor) => {
        caret(editor, 'Item one', offset)
        press(editor, 'Enter')
      })
      expect(xml).not.toContain('<w:del')
      expect(rejected.lines, String(offset)).toEqual(left)
    }
  })

  it('then Backspace joins the paragraph again, with no change left', async () => {
    for (const offset of [0, 4, 9]) {
      const out = saved(
        await editAndSave(BODY, (editor) => {
          track(editor)
          caret(editor, 'Beta two.', offset)
          press(editor, 'Enter')
          press(editor, 'Backspace')
          expect(collectRevisions(editor.state.doc)).toEqual([])
          expect(lines(editor)).toEqual(BEFORE)
        }),
      )
      expect(out.xml).toContain('<w:jc w:val="center"/>')
    }
  })

  it('and Backspace after typing keeps the typed text an insertion', async () => {
    const { rejected, accepted } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta two.')
      press(editor, 'Enter')
      editor.commands.insertContent('new')
      caret(editor, 'new', 0)
      press(editor, 'Backspace')
    })
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta two.new', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })
})

describe('a deletion over paragraphs while tracking', () => {
  it('Backspace at the start of a paragraph of the file joins nothing', async () => {
    const { xml, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta', 0)
      press(editor, 'Backspace')
      expect(editor.state.selection.from).toBe(after(editor, 'Alpha one.'))
    })
    expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('strikes the text once and keeps the paragraphs apart', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'one', 'Beta')
      press(editor, 'Backspace')
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(xml.match(/<w:delText/g)).toHaveLength(2)
    expect(accepted.lines).toEqual(['Alpha ', ' two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
    expect(rejected.xml.match(/<w:jc w:val="center"\/>/g)).toHaveLength(1)
  })

  it('records a paragraph between two others as deleted', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'one', 'Ta')
      press(editor, 'Backspace')
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(accepted.lines).toEqual(['Alpha ', 'il'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('from the start of a paragraph into the next keeps the struck text', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'Alpha', 'Beta')
      editor.commands.deleteSelection()
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(accepted.lines).toEqual([' two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('replaced by typed text keeps both beside the new text', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      editor.commands.insertContentAt(
        { from: after(editor, 'one', 0), to: after(editor, 'Beta') },
        'new',
      )
    })
    expect(accepted.lines).toEqual(['Alpha new', ' two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('in a table cell strikes the text and keeps the paragraphs', async () => {
    const body =
      '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      `<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p('Cell one')}${p('Cell two')}</w:tc></w:tr></w:tbl>${p('Tail')}`
    const { rejected } = await outcomes(body, (editor) => {
      editor.commands.setTextSelection({
        from: after(editor, 'Cell one', 5),
        to: after(editor, 'Cell two', 4),
      })
      press(editor, 'Backspace')
    })
    expect(rejected.lines).toEqual(['Cell oneCell two', 'Tail'])
  })

  it('is undone in one step', async () => {
    await editAndSave(BODY, (editor) => {
      track(editor)
      select(editor, 'one', 'Ta')
      press(editor, 'Backspace')
      editor.commands.undo()
      expect(lines(editor)).toEqual(BEFORE)
      expect(collectRevisions(editor.state.doc)).toEqual([])
    })
  })
})

describe('Backspace behind struck text', () => {
  it('deletes a whole emoji, and Reject All puts it back', async () => {
    const family = '👨‍👩‍👧'
    const { xml, accepted, rejected } = await outcomes(p(`Hi 👍🏽${family}x`), (editor) => {
      caret(editor, 'x')
      editor.commands.deleteRange({ from: after(editor, 'x', 0), to: after(editor, 'x') })
      caret(editor, 'x')
      press(editor, 'Backspace')
    })
    expect(xml).toContain(`>${family}x</w:delText>`)
    expect(accepted.lines).toEqual(['Hi 👍🏽'])
    expect(rejected.lines).toEqual([`Hi 👍🏽${family}x`])
  })
})
