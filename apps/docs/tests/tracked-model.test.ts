// SPDX-License-Identifier: Apache-2.0
// The invariants of tracked changes (docs-word-fidelity.md, 10, Paragraph marks): random Word
// files settled as Word settles them, and random edits that Reject All takes back exactly. A
// failure names the seed.
import {
  acceptAllRevisions,
  acceptCurrentRevision,
  collectRevisions,
  rejectAllRevisions,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

type Author = 'Ann' | 'Bob'
interface Change {
  ins?: Author
  del?: Author
}
interface Paragraph {
  runs: Array<Change & { text: string }>
  mark: Change
  props: keyof typeof PROPS
}
const PROPS = {
  plain: '',
  centred: '<w:jc w:val="center"/>',
  right: '<w:jc w:val="right"/>',
  item: '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
}
const TABLE =
  '<w:tbl><w:tblPr><w:tblW w:w="900" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid>' +
  `<w:tr><w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr><w:p>${run('cell')}</w:p></w:tc></w:tr></w:tbl>`

function randomOf(seed: number) {
  let state = seed * 7919
  return (n: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return (state >> 8) % n
  }
}

let ids = 100
const attrs = (author: Author) =>
  `w:id="${ids++}" w:author="${author}" w:date="2026-12-01T00:00:00Z"`

function paragraphXml({ runs, mark, props }: Paragraph): string {
  const rPr =
    (mark.ins ? `<w:ins ${attrs(mark.ins)}/>` : '') +
    (mark.del ? `<w:del ${attrs(mark.del)}/>` : '')
  const pPr = PROPS[props] + (rPr && `<w:rPr>${rPr}</w:rPr>`)
  const content = runs.map(({ text, ins, del }) => {
    let xml = del ? run(text).replace(/w:t(?=[ >])/g, 'w:delText') : run(text)
    if (del) xml = `<w:del ${attrs(del)}>${xml}</w:del>`
    return ins ? `<w:ins ${attrs(ins)}>${xml}</w:ins>` : xml
  })
  return `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${content.join('')}</w:p>`
}

type Item = Paragraph | 'table'

function randomFile(seed: number, tables: boolean): Item[] {
  const random = randomOf(seed)
  const change = (): Change =>
    [
      {},
      {},
      { ins: 'Ann' },
      { ins: 'Bob' },
      { del: 'Ann' },
      { del: 'Bob' },
      { ins: 'Ann', del: 'Bob' },
    ][random(7)] as Change
  const items: Item[] = []
  let letter = 0
  for (let left = 2 + random(5); left > 0; left--) {
    items.push({
      runs: Array.from({ length: random(4) }, () => ({
        text: String.fromCharCode(97 + (letter++ % 26)).repeat(1 + random(3)),
        ...change(),
      })),
      mark: left > 1 ? change() : {},
      props: (['plain', 'centred', 'right', 'item'] as const)[random(4)]!,
    })
    if (tables && left > 1 && random(4) === 0) items.push('table')
  }
  return items
}

/** what Word leaves: removed marks join a paragraph with the next one, whose properties stay */
function settled(items: Item[], removed: 'ins' | 'del'): string[] {
  const out: string[] = []
  let carried = ''
  items.forEach((item, i) => {
    if (item === 'table') return void out.push('table')
    carried += item.runs.flatMap((r) => (r[removed] ? [] : r.text)).join('')
    const next = items[i + 1]
    if (item.mark[removed] && next !== 'table') return
    // before a table there is nothing to join: an empty paragraph goes, another stays
    if (!item.mark[removed] || carried) out.push(`${item.props}:${carried}`)
    carried = ''
  })
  return out
}

function shown(editor: Editor): string[] {
  return editor.state.doc.children.map((node) => {
    if (node.type.name === 'docTable') return 'table'
    const { align } = node.attrs
    const props =
      node.type.name === 'docListItem'
        ? 'item'
        : align === 'center'
          ? 'centred'
          : align === 'right'
            ? 'right'
            : 'plain'
    return `${props}:${node.textContent}`
  })
}

const body = (items: Item[]) =>
  items.map((item) => (item === 'table' ? TABLE : paragraphXml(item))).join('')

describe('a Word file with tracked text and paragraph marks', () => {
  for (const [name, settle, removed] of [
    ['Accept All', acceptAllRevisions, 'del'],
    ['Reject All', rejectAllRevisions, 'ins'],
  ] as const)
    it(`${name} gives what Word gives, and so does the saved file`, async () => {
      for (let seed = 1; seed <= 60; seed++) {
        const items = randomFile(seed, seed % 2 === 0)
        const xml = body(items)
        const want = settled(items, removed)
        const outcome = saved(
          await editAndSave(xml, (editor) => {
            settle(editor)
            expect(shown(editor), `#${seed} ${xml}`).toEqual(want)
            expect(collectRevisions(editor.state.doc), `#${seed}`).toEqual([])
          }),
        )
        expect(outcome.xml, `#${seed}`).not.toMatch(/<w:(?:ins|del)\b/)
        await editAndSave(outcome.xml.slice('<w:body>'.length), (editor) => {
          expect(shown(editor), `#${seed} reopened`).toEqual(want)
        })
      }
    })

  for (const [name, step, removed] of [
    ['accepting', acceptCurrentRevision, 'del'],
    ['rejecting', rejectCurrentRevision, 'ins'],
  ] as const)
    it(`${name} one change after another ends like settling all`, async () => {
      for (let seed = 1; seed <= 40; seed++) {
        const items = randomFile(seed, false)
        const random = randomOf(seed + 1000)
        await editAndSave(body(items), (editor) => {
          for (let guard = 100; guard > 0 && step(editor); guard--)
            editor.commands.setTextSelection(1 + random(editor.state.doc.content.size - 1))
          expect(shown(editor), `#${seed} ${body(items)}`).toEqual(settled(items, removed))
        })
      }
    })

  it('an edit elsewhere in the paragraph keeps the marks, with their authors', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const items = randomFile(seed, false)
      const marks = (editor: Editor) =>
        editor.state.doc.children.map((node) => [
          node.attrs.paraMarkIns,
          node.attrs.paraMarkDel,
          node.attrs.blockRevision?.author,
        ])
      let before: unknown
      const { xml } = saved(
        await editAndSave(body(items), (editor) => {
          before = marks(editor)
          editor.state.doc.forEach((node, pos) => {
            if (!node.attrs.blockRevision)
              editor.view.dispatch(editor.state.tr.insertText('Z', pos + 1))
          })
        }),
      )
      const count = (s: string) => s.match(/<w:rPr>(?:<w:(?:ins|del) [^>]*\/>)+<\/w:rPr>/g)?.length
      expect(count(xml), `#${seed}`).toBe(count(body(items)))
      await editAndSave(xml.slice('<w:body>'.length), (editor) => {
        if (items.every((item) => item === 'table' || item.runs.length))
          expect(JSON.stringify(marks(editor)).match(/Ann|Bob/g), `#${seed}`).toEqual(
            JSON.stringify(before).match(/Ann|Bob/g),
          )
      })
    }
  })
})

describe('a paragraph mark', () => {
  const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
  const p = (text: string, mark = '', pPr = '') =>
    `<w:p><w:pPr>${pPr}${mark && `<w:rPr><w:${mark} ${by}/></w:rPr>`}</w:pPr>${text}</w:p>`

  it('is listed with the text it follows as one change, else as one of its own', async () => {
    await editAndSave(
      p(run('One') + `<w:ins ${by}>${run('two')}</w:ins>`, 'ins') + p(run('Three'), 'del') + p(''),
      (editor) => {
        const { doc } = editor.state
        expect(
          collectRevisions(doc).map((r) => [r.kind, r.author, doc.textBetween(r.from, r.to)]),
        ).toEqual([
          ['ins', 'Bob', 'two'],
          ['del', 'Bob', ''],
        ])
      },
    )
  })

  it('that goes joins the bookmarks of both paragraphs', async () => {
    const mark = (id: number, name: string) =>
      `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${run(name)}<w:bookmarkEnd w:id="${id}"/>`
    const { xml } = saved(
      await editAndSave(p(mark(1, 'first'), 'del') + p(mark(2, 'second')), acceptAllRevisions),
    )
    expect(xml.match(/<w:p[ >]/g)).toHaveLength(1)
    expect(xml).toMatch(/w:name="first"/)
    expect(xml).toMatch(/w:name="second"/)
  })

  it('that goes with a section break in it leaves the break', async () => {
    const section = '<w:sectPr><w:pgSz w:w="15840" w:h="12240"/></w:sectPr>'
    const broken = `<w:p><w:pPr><w:rPr><w:del ${by}/></w:rPr>${section}</w:pPr>${run('One')}</w:p>`
    const { xml } = saved(await editAndSave(broken + p(run('Two')), acceptAllRevisions))
    expect(xml.split('<w:sectPr')).toHaveLength(2)
    expect(xml).toMatch(/One[\s\S]*Two/)
    expect(xml.match(/<w:p[ >]/g)).toHaveLength(1)
  })

  it('of a list item in a table cell joins the next item, in the saved file too', async () => {
    const item = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
    const cell = p(run('One'), 'ins', item) + p(run('Two'), '', item)
    const { xml } = saved(
      await editAndSave(
        TABLE.replace(`<w:p>${run('cell')}</w:p>`, cell) + p(run('Tail')),
        rejectAllRevisions,
      ),
    )
    expect(xml).not.toMatch(/<w:ins\b/)
    await editAndSave(xml.slice('<w:body>'.length), (editor) => {
      const items: string[] = []
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'docListItem') items.push(node.textContent)
      })
      expect(items).toEqual(['OneTwo'])
    })
  })

  it('Enter in a paragraph whose mark is tracked leaves the change at its end', async () => {
    await editAndSave(p(run('OneTwo'), 'del') + p(run('Three')), (editor) => {
      editor.commands.setTextSelection(after(editor, 'One'))
      editor.commands.splitBlock()
      acceptAllRevisions(editor)
      expect(editor.state.doc.children.map((node) => node.textContent)).toEqual(['One', 'TwoThree'])
    })
  })

  it('a moved phrase goes without the live text beside it', async () => {
    const moved = `<w:moveFrom ${by}>${run('gone')}</w:moveFrom>${run('stays')}`
    for (const [settle, text] of [
      [acceptAllRevisions, 'stays'],
      [rejectAllRevisions, 'gonestays'],
    ] as const)
      await editAndSave(`<w:p>${moved}</w:p>` + p(run('Next')), (editor) => {
        expect(collectRevisions(editor.state.doc).map((r) => r.kind)).toEqual(['moveFrom'])
        settle(editor)
        expect(editor.state.doc.firstChild!.textContent).toBe(text)
      })
  })

  it('text typed into an empty paragraph goes without the paragraph', async () => {
    await editAndSave(p(run('One')) + p('') + p(run('Two')), (editor) => {
      const { doc } = editor.state
      editor.storage.trackChanges.enabled = true
      editor.view.dispatch(editor.state.tr.insertText('new', 1 + doc.firstChild!.nodeSize))
      rejectAllRevisions(editor)
      expect(editor.state.doc.eq(doc)).toBe(true)
    })
  })
})

// The recorder still infers splits and joins (step 2 of the model turns these into plain tests)
describe('random edits while tracking', () => {
  const START =
    `<w:p>${run('abcd')}</w:p>` +
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run('efgh')}</w:p>` +
    `<w:p>${run('ijkl')}</w:p>`
  const press = (editor: Editor, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    const { selection } = editor.state
    if (!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)))
      if (!selection.empty) editor.commands.deleteSelection()
  }
  const edit = (editor: Editor, seed: number, count: number) => {
    const random = randomOf(seed)
    editor.storage.trackChanges.author = 'Me'
    for (let left = count; left > 0; left--) {
      const place = () => {
        const { doc } = editor.state
        let at = 0
        while (!doc.resolve(at).parent.inlineContent) at = 1 + random(doc.content.size - 1)
        return at
      }
      const [a, b] = [place(), place()]
      const from = Math.min(a, b)
      editor.commands.setTextSelection({ from, to: random(2) ? Math.max(a, b) : from })
      const action = random(4)
      if (action === 0) editor.view.dispatch(editor.state.tr.insertText('X'))
      else if (action < 3) press(editor, action === 1 ? 'Enter' : 'Backspace')
      else editor.commands.updateAttributes('docParagraph', { align: 'right' })
    }
  }

  it.fails('Reject All gives the document itself', async () => {
    for (let seed = 1; seed <= 60; seed++)
      await editAndSave(START, (editor) => {
        const { doc } = editor.state
        editor.storage.trackChanges.enabled = true
        edit(editor, seed, 1 + (seed % 4))
        rejectAllRevisions(editor)
        expect(editor.state.doc.toJSON(), `#${seed}`).toEqual(doc.toJSON())
      })
  })

  it.fails('Accept All gives what the edit gives without tracking', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      let plain: unknown
      await editAndSave(START, (editor) => {
        edit(editor, seed, 1)
        plain = editor.state.doc.toJSON()
      })
      await editAndSave(START, (editor) => {
        editor.storage.trackChanges.enabled = true
        edit(editor, seed, 1)
        acceptAllRevisions(editor)
        expect(editor.state.doc.toJSON(), `#${seed}`).toEqual(plain)
      })
    }
  })
})
