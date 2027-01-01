// SPDX-License-Identifier: Apache-2.0
// The invariants of tracked changes (docs-word-fidelity.md, 10, Paragraph marks): random Word
// files settled as Word settles them, and random edits that Reject All takes back exactly. A
// failure names the seed.
import { applyRevisionSelection } from '@gladoffice/docs-core/ai/revision-ops'
import {
  acceptAllRevisions,
  applyRevisionsBy,
  collectRevisions,
  rejectAllRevisions,
  selectRevision,
} from '@gladoffice/docs-core/editor/revisions'
import {
  acceptCurrentRevision,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/settle-current'
import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PmNode, Slice } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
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

describe('a Word file with tracked text and paragraph marks', { timeout: 60_000 }, () => {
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
        editor.state.doc.children.map((node) => [node.attrs.paraMarkIns, node.attrs.paraMarkDel])
      let before: unknown
      const { xml } = saved(
        await editAndSave(body(items), (editor) => {
          before = marks(editor)
          editor.state.doc.forEach((node, pos) => {
            if (node.isTextblock) editor.view.dispatch(editor.state.tr.insertText('Z', pos + 1))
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

  it('settling either end of a named move keeps one copy', async () => {
    const half = (side: string, id: number) =>
      p(
        `<w:${side}RangeStart w:id="${id}" w:name="trip"/><w:${side} ${by}>${run('Moved')}</w:${side}><w:${side}RangeEnd w:id="${id}"/>`,
        side,
      )
    const body = half('moveTo', 1) + p(run('First')) + half('moveFrom', 2) + p(run('Last'))
    await editAndSave(body, (editor) => {
      applyRevisionSelection(editor, { ids: ['r1'] }, 'reject')
      acceptAllRevisions(editor)
      expect(editor.state.doc.textContent).toBe('FirstMovedLast')
    })
    await editAndSave(body, (editor) => {
      selectRevision(editor, collectRevisions(editor.state.doc)[1]!)
      acceptCurrentRevision(editor)
      rejectAllRevisions(editor)
      expect(editor.state.doc.textContent).toBe('MovedFirstLast')
    })
    await editAndSave(body + half('moveTo', 3), (editor) => {
      applyRevisionSelection(editor, { ids: ['r1'] }, 'reject')
      expect(collectRevisions(editor.state.doc)).toHaveLength(2)
    })
  })

  it('a move of two paragraphs is settled whole', async () => {
    const half = (side: string, id: number) => {
      const moved = (text: string) => `<w:${side} ${by}>${run(text)}</w:${side}>`
      const [start, end] = [
        `<w:${side}RangeStart w:id="${id}" w:name="trip"/>`,
        `<w:${side}RangeEnd w:id="${id}"/>`,
      ]
      return p(start + moved('One'), side) + p(moved('Two') + end, side)
    }
    const body = half('moveTo', 1) + p(run('Mid')) + half('moveFrom', 2) + p(run('Last'))
    await editAndSave(body, (editor) => {
      expect(collectRevisions(editor.state.doc).map((r) => r.kind)).toEqual(['moveTo', 'moveFrom'])
      applyRevisionSelection(editor, { ids: ['r1'] }, 'reject')
      expect(collectRevisions(editor.state.doc)).toEqual([])
      expect(editor.state.doc.textContent).toBe('MidOneTwoLast')
    })
  })

  it('the inserting author can settle text under another deletion', async () => {
    const body = paragraphXml({
      runs: [
        { text: 'green', ins: 'Ann', del: 'Bob' },
        { text: 'field', ins: 'Bob', del: 'Bob' },
      ],
      mark: {},
      props: 'plain',
    })
    await editAndSave(body, (editor) => {
      applyRevisionSelection(editor, { author: 'ann' }, 'accept')
      expect(collectRevisions(editor.state.doc).map((r) => r.kind)).toEqual(['del', 'both'])
      rejectAllRevisions(editor)
      expect(editor.state.doc.textContent).toBe('green')
    })
    await editAndSave(body, (editor) => {
      applyRevisionsBy(editor, 'Ann', 'reject')
      expect(editor.state.doc.textContent).toBe('field')
    })
  })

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
    // before a table, where an empty paragraph has nothing to join and goes otherwise
    const struck = `<w:del ${by}>${run('One').replace(/w:t(?=[ >])/g, 'w:delText')}</w:del>`
    const all = broken.replace(run('One'), () => struck) + TABLE + p(run('Tail'))
    expect(saved(await editAndSave(all, acceptAllRevisions)).xml.split('<w:sectPr')).toHaveLength(2)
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

describe('random edits while tracking', { timeout: 60_000 }, () => {
  const SEEDS = 15
  const by = 'w:id="9" w:author="Bob" w:date="2026-12-01T00:00:00Z"'
  const p = (content: string, pPr = '') => `<w:p><w:pPr>${pPr}</w:pPr>${content}</w:p>`
  const named = (name: string, text: string) =>
    `<w:bookmarkStart w:id="5" w:name="${name}"/>${run(text)}<w:bookmarkEnd w:id="5"/>`
  // what the editor has no field for (a language, the complex-script font) stays with the text
  const bold = (text: string, more = '') =>
    run(text).replace(
      '<w:r>',
      `<w:r><w:rPr><w:rFonts w:cs="Arial"/><w:b/>${more}<w:lang w:val="fr-FR"/></w:rPr>`,
    )
  const struck = (xml: string) => `<w:del ${by}>${xml.replace(/w:t(?=[ >])/g, 'w:delText')}</w:del>`
  const STARTS: Record<string, string> = {
    paragraphs:
      p(run('abcd')) +
      p(run('ef') + bold('gh'), PROPS.centred) +
      p(bold('ij')) +
      p(run('k\n').replace('\n', '</w:t><w:br/><w:t>') + run('l')),
    'a heading, a list and a bookmark':
      p(run('head'), '<w:pStyle w:val="Heading1"/>') +
      p(run('item'), PROPS.item) +
      p(named('here', 'mark'), PROPS.item) +
      p('') +
      p(run('last'), '<w:keepNext/><w:pageBreakBefore/>'),
    'a section and a table':
      p(run('one'), PROPS.centred + '<w:sectPr><w:pgSz w:w="15840" w:h="12240"/></w:sectPr>') +
      p(run('two')) +
      TABLE +
      p(run('three'), PROPS.right),
    'a cell':
      p('') +
      TABLE.replace(`<w:p>${run('cell')}</w:p>`, () =>
        [
          p(run('ab'), PROPS.centred) + p(named('here', 'cd')) + p(bold('ef'), PROPS.item),
          p(run('gh'), `${PROPS.right}<w:rPr><w:ins ${by}/></w:rPr>`) + p(run('ij')),
        ].join(''),
      ) +
      p(''),
    'the changes of another author':
      p(`<w:ins ${by}>${run('new')}</w:ins>`, `${PROPS.right}<w:rPr><w:ins ${by}/></w:rPr>`) +
      p(struck(bold('title'))) +
      p(`<w:ins ${by}>${bold('line')}</w:ins>`) +
      p(run('ab') + struck(run('gone'))) +
      p(bold('styled', `<w:rPrChange ${by}><w:rPr><w:lang w:val="fr-FR"/></w:rPr></w:rPrChange>`)) +
      p(run('cut'), `${PROPS.centred}<w:rPr><w:del ${by}/></w:rPr>`) +
      p(run('last')),
  }
  const press = (editor: Editor, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    const { selection, tr } = editor.state
    if (editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))) return
    // what a browser does itself
    const { $from, from } = selection
    if (!selection.empty) editor.commands.deleteSelection()
    else if (key === 'Backspace' && $from.nodeBefore)
      editor.view.dispatch(tr.delete(from - 1, from))
    else if (key === 'Delete' && $from.nodeAfter) editor.view.dispatch(tr.delete(from, from + 1))
  }
  const paste = (editor: Editor) => {
    const { schema, tr } = editor.state
    const lines = ['P', 'Q'].map((s) => schema.nodes.docParagraph!.create(null, schema.text(s)))
    editor.view.dispatch(tr.replaceSelection(new Slice(Fragment.from(lines), 1, 1)))
  }
  const edit = (editor: Editor, seed: number, count: number, author = 'Me', actions = 7) => {
    const random = randomOf(seed)
    editor.storage.trackChanges.author = author
    for (let left = count; left > 0; left--) {
      // no change holds a deletion from the text into a cell
      const place = (beside?: PmNode) => {
        const { doc } = editor.state
        for (;;) {
          const $at = doc.resolve(1 + random(doc.content.size - 1))
          if ($at.parent.inlineContent && (!beside || $at.node(-1) === beside)) return $at
        }
      }
      const $a = place()
      const [a, b] = [$a.pos, place($a.node(-1)).pos]
      const from = Math.min(a, b)
      editor.commands.setTextSelection({ from, to: random(2) ? Math.max(a, b) : from })
      const action = random(actions)
      if (action === 0) editor.view.dispatch(editor.state.tr.insertText('X'))
      else if (action < 4) press(editor, ['Enter', 'Backspace', 'Delete'][action - 1]!)
      else if (action === 4) paste(editor)
      else if (action === 5) editor.commands.updateAttributes('docParagraph', { align: 'right' })
      else editor.commands.toggleMark('bold')
    }
  }
  it('Reject All keeps a cell bookmark after Enter and Backspace on the new line', async () => {
    const written = await editAndSave(STARTS['a cell']!, (editor) => {
      rejectAllRevisions(editor)
      editor.storage.trackChanges.enabled = true
      edit(editor, 3, 3, 'Bob')
      edit(editor, 903, 3)
      rejectAllRevisions(editor)
    })
    await editAndSave(saved(written).bytes, (editor) => {
      expect(editor.state.doc.resolve(after(editor, 'cd')).parent.attrs.bookmarks).toEqual(['here'])
    })
  })

  const ALL = { accept: acceptAllRevisions, reject: rejectAllRevisions }
  const NEXT = { accept: acceptCurrentRevision, reject: rejectCurrentRevision }
  /** all at once, or one change after another, each time with another selection */
  const settle = (editor: Editor, mode: 'accept' | 'reject', seed: number, one = !(seed % 3)) => {
    const random = randomOf(seed + 500)
    const select = () => {
      const { doc, tr } = editor.state
      const $from = doc.resolve(random(doc.content.size + 1))
      const $to = random(2) ? doc.resolve(random(doc.content.size + 1)) : $from
      editor.view.dispatch(tr.setSelection(TextSelection.between($from, $to)))
    }
    select()
    if (!one) return ALL[mode](editor)
    for (let guard = 200; guard > 0 && NEXT[mode](editor); guard--) select()
    expect(collectRevisions(editor.state.doc), `#${seed}`).toEqual([])
  }
  /** the document without the format the caret keeps in an empty paragraph, which no file holds */
  const whole = (node: PmNode) =>
    JSON.parse(JSON.stringify(node, (key, value) => (key === 'caretMarks' ? null : value)))
  /** which paragraph of the file a paragraph is */
  const PLACE = ['docxIndex', 'cellSource', 'cellBefore']
  /** without what stays with a paragraph's end or its text when it is joined, which an edit without
   *  tracking loses: the original it saves over, its section break and its bookmarks */
  const content = (editor: Editor) =>
    JSON.parse(
      JSON.stringify(editor.getJSON(), (key, value) =>
        [...PLACE, 'sectionBreak', 'bookmarks', 'caretMarks'].includes(key) ? null : value,
      ),
    ).content
  const paragraphs = (node: PmNode): PmNode[] =>
    node.isTextblock || node.isAtom ? [node] : [node, ...node.children.flatMap(paragraphs)]
  /** what a reader sees, which a saved file gives back */
  const look = (editor: Editor) =>
    paragraphs(editor.state.doc).map(({ type, attrs, textContent, children }) => [
      type.isTextblock,
      textContent,
      type.isTextblock &&
        children
          .map(({ marks, text }) =>
            marks.some((m) => m.type.name === 'bold') ? `*${text}*` : text,
          )
          .join('')
          .replaceAll('**', ''),
      // a new list item without a style is saved in Word's own
      attrs.styleId === 'ListParagraph' ? null : (attrs.styleId ?? null),
      ...['numId', 'align', 'keepNext', 'pageBreakBefore', 'sectionBreak', 'bookmarks'].map(
        // a table cell's alignment is that of its paragraphs when it was read
        (attr) => (type.isTextblock ? (attrs[attr] ?? null) : null),
      ),
    ])

  for (const [name, start] of Object.entries(STARTS)) {
    it(`Reject All gives the document itself, and Undo too: ${name}`, async () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        let want: unknown
        await editAndSave(start, (editor) => {
          rejectAllRevisions(editor)
          want = whole(editor.state.doc)
        })
        await editAndSave(start, (editor) => {
          const { doc } = editor.state
          editor.storage.trackChanges.enabled = true
          edit(editor, seed, 1 + (seed % 4))
          settle(editor, 'reject', seed)
          expect(whole(editor.state.doc), `#${seed}`).toEqual(want)
          while (editor.commands.undo());
          expect(whole(editor.state.doc), `#${seed}: undone`).toEqual(whole(doc))
        })
      }
    })

    it(`two authors, one after the other: ${name}`, async () => {
      for (let seed = 1; seed <= SEEDS; seed++)
        await editAndSave(start, (editor) => {
          rejectAllRevisions(editor)
          const original = whole(editor.state.doc)
          editor.storage.trackChanges.enabled = true
          edit(editor, seed, 1 + (seed % 3), 'Bob')
          const { state } = editor
          // Backspace takes a list item's format
          if (!name.includes('list')) {
            edit(editor, seed + 900, 1 + (seed % 4))
            applyRevisionsBy(editor, 'Me', 'reject')
            expect(whole(editor.state.doc), `#${seed}: mine rejected`).toEqual(whole(state.doc))
            editor.view.updateState(state)
          }
          edit(editor, seed + 900, 1 + (seed % 4))
          rejectAllRevisions(editor)
          expect(whole(editor.state.doc), `#${seed}: all rejected`).toEqual(original)
        })
    })

    it(`settling is no edit, whichever change is selected: ${name}`, async () => {
      for (let seed = 1; seed <= SEEDS / 3; seed++)
        await editAndSave(start, (editor) => {
          const { trackChanges } = editor.storage
          trackChanges.enabled = true
          edit(editor, seed, seed % 4)
          const { state } = editor
          for (const all of Object.values(ALL)) {
            trackChanges.enabled = false
            all(editor)
            const want = whole(editor.state.doc)
            trackChanges.enabled = true
            for (const change of collectRevisions(state.doc)) {
              editor.view.updateState(state)
              selectRevision(editor, change)
              all(editor)
              expect(whole(editor.state.doc), `#${seed} at ${change.from}`).toEqual(want)
            }
            editor.view.updateState(state)
          }
        })
    })

    // without tracking, a key takes text another author deleted; with it, it steps over that
    if (name === 'the changes of another author') continue
    // an Enter at the end of a heading or a list goes on as body text; over a selection, with
    // tracking, the empty paragraph keeps the look of the deleted end instead
    const looksStay = name.includes('heading') || name === 'a cell'
    const settledContent = (editor: Editor) =>
      JSON.parse(
        JSON.stringify(content(editor), (_key, value) =>
          looksStay && /^doc(?:Paragraph|Heading|ListItem)$/.test(value?.type) && !value.content
            ? 'empty'
            : value,
        ),
      )
    it(`Accept All gives what the edit gives without tracking: ${name}`, async () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        let plain: unknown
        await editAndSave(start, (editor) => {
          edit(editor, seed, 1)
          acceptAllRevisions(editor)
          plain = settledContent(editor)
        })
        await editAndSave(start, (editor) => {
          editor.storage.trackChanges.enabled = true
          edit(editor, seed, 1)
          // alone, a deletion before a deleted table finds no paragraph to join yet
          settle(editor, 'accept', seed, !(seed % 3) && !start.includes(TABLE))
          expect(settledContent(editor), `#${seed}`).toEqual(plain)
        })
      }
    })
  }

  for (const [name, start] of Object.entries(STARTS))
    it(`the saved file settles as the document does: ${name}`, async () => {
      for (let seed = 1; seed <= SEEDS / 3; seed++) {
        let emptied = false
        const tracked = (editor: Editor) => {
          editor.storage.trackChanges.enabled = true
          edit(editor, seed, 1 + (seed % 4))
          editor.state.doc.forEach(({ attrs, content }) => {
            emptied ||= attrs.sectionBreak && !content.size
          })
        }
        const { xml } = saved(await editAndSave(start, tracked))
        // a section's empty last paragraph reopens as a block that holds no changes yet
        if (emptied) continue
        for (const mode of ['accept', 'reject'] as const) {
          let live: unknown
          await editAndSave(start, (editor) => {
            tracked(editor)
            settle(editor, mode, seed, false)
            live = look(editor)
          })
          const again = await editAndSave(xml.slice('<w:body>'.length), (editor) => {
            settle(editor, mode, seed + 1, false)
            expect(look(editor), `#${seed} ${xml}`).toEqual(live)
          })
          expect(saved(again).xml, `#${seed}`).not.toMatch(/<w:(?:ins|del|[pr]PrChange)\b/)
        }
      }
    })
})
