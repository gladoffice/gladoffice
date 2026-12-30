// SPDX-License-Identifier: Apache-2.0
/**
 * The context menu's Restart at 1 and Continue Numbering (numbering-actions.ts): the list
 * really restarts or continues, live and in the saved numbering.xml / w:numPr.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  buildBlankDocx,
  computeListMarkers,
  parseDocx,
  saveDocx,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { paragraphListActions, type ParagraphGroupProps } from '../src/renderer/paragraph-group'
import { applyParagraphStyleId } from '../src/renderer/style-actions'
import { editListLevel, setNumberingValue } from '../src/renderer/numbering-dialog-actions'
import { EMPTY_PENDING_NUMBERING, type PendingNumbering } from '../src/renderer/doc-state'
import {
  allocateListNumId,
  continueNumbering,
  pruneUnreferencedNumbering,
  restartNumbering,
  type NumberingContext,
} from '../src/renderer/numbering-actions'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

async function harness(file?: Uint8Array) {
  const parsed = await parseDocx(file ?? (await buildBlankDocx()))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  editor.storage.listNumbering.defs = new Map(parsed.numbering)
  editor.storage.listNumbering.styles = parsed.styles
  let pending: PendingNumbering = EMPTY_PENDING_NUMBERING
  const statuses: string[] = []
  const ctx: NumberingContext = {
    withStoreUndo: (change) => change(),
    editor,
    doc: { parsed } as never,
    pendingNumbering: pending,
    setPendingNumbering: (update) => {
      pending = update(pending)
      ctx.pendingNumbering = pending
    },
    numIdFloorRef: { current: 0 },
    setStatus: (status) => statuses.push(status),
  }
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as never, parsed.blocks)
    const bytes = await saveDocx(parsed, plan.saveBlocks, {
      numbering: pruneUnreferencedNumbering(pending, editor.getJSON() as never),
    })
    return Object.assign(await parseDocx(bytes), { bytes, zip: await JSZip.loadAsync(bytes) })
  }
  return { editor, ctx, statuses, save }
}

function setItems(editor: Editor, items: Array<{ text: string; numId: string } | string>) {
  const nodes = items.map((item) =>
    editor.schema.nodeFromJSON(
      typeof item === 'string'
        ? { type: 'docParagraph', content: [{ type: 'text', text: item }] }
        : {
            type: 'docListItem',
            attrs: { kind: 'ordered', numId: item.numId, ilvl: 0 },
            content: [{ type: 'text', text: item.text }],
          },
    ),
  )
  editor.view.dispatch(
    editor.state.tr
      .replaceWith(0, editor.state.doc.content.size, nodes)
      .setMeta('addToHistory', false),
  )
}

/** caret into the block at `index` */
function caretIn(editor: Editor, index: number) {
  let pos = 0
  for (let i = 0; i < index; i++) pos += editor.state.doc.child(i).nodeSize
  editor.commands.setTextSelection(pos + 1)
}

function numIds(editor: Editor) {
  const ids: Array<string | null> = []
  editor.state.doc.forEach((node) => {
    ids.push(node.type.name === 'docListItem' ? (node.attrs.numId as string) : null)
  })
  return ids
}

function markers(editor: Editor) {
  const refs: Array<{ numId: string | null; ilvl: number }> = []
  editor.state.doc.forEach((node) => {
    if (node.type.name === 'docListItem')
      refs.push({ numId: node.attrs.numId as string, ilvl: Number(node.attrs.ilvl) || 0 })
  })
  return computeListMarkers(refs, editor.storage.listNumbering.defs as Map<string, NumberingDef>)
}

describe('removing numbering', () => {
  const style = '<w:pStyle w:val="Chapter"/>'
  const off = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>'
  const paragraph = (props: string, text = 'Intro') =>
    `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  const open = async (bodyXml = paragraph(style)) =>
    harness(
      await buildDocx({
        bodyXml,
        withNumbering: true,
        extraStylesXml:
          '<w:style w:type="paragraph" w:styleId="Numbered"><w:name w:val="Numbered"/>' +
          '<w:pPr><w:numPr><w:numId w:val="2"/></w:numPr></w:pPr></w:style>' +
          '<w:style w:type="paragraph" w:styleId="Chapter"><w:name w:val="heading 1"/>' +
          '<w:basedOn w:val="Numbered"/></w:style>',
      }),
    )

  it('Backspace removes a heading number across saves and Undo brings it back', async () => {
    const untouched = paragraph(style, 'Next')
    const { editor, save } = await open(paragraph(style) + untouched)
    expect(numIds(editor)).toEqual(['2', '2'])
    editor.commands.keyboardShortcut('Backspace')
    expect(numIds(editor)).toEqual([null, '2'])
    const first = await save()
    expect(first.blocks[0].list).toBeUndefined()
    expect(first.blocks[0].rawPPr).toContain(style + off)
    expect(first.blocks[1].originalXml).toBe(untouched)
    const reopened = await harness(first.bytes)
    reopened.editor.commands.insertContent('New ')
    const second = await reopened.save()
    expect(second.blocks[0].list).toBeUndefined()
    expect(second.blocks[0].rawPPr).toContain(off)
    expect(second.blocks[0].originalXml).toContain('New ')
    editor.commands.undo()
    expect(numIds(editor)).toEqual(['2', '2'])
    expect((await save()).blocks[0].originalXml).toBe(paragraph(style))
  })

  it('the list button leaves a heading unnumbered after reopening', async () => {
    const { editor, save } = await open()
    paragraphListActions(
      () => ({ editor }) as ParagraphGroupProps,
      () => true,
    ).toggle('ordered')
    expect(numIds(editor)).toEqual([null])
    const [heading] = (await save()).blocks
    expect(heading.list).toBeUndefined()
    expect(heading.rawPPr).toContain(style + off)
  })

  it('a heading added with Enter stays unnumbered after Backspace and reopening', async () => {
    const { editor, save } = await open()
    editor.commands.keyboardShortcut('Enter')
    expect(numIds(editor)).toEqual(['2', '2'])
    caretIn(editor, 0)
    editor.commands.keyboardShortcut('Backspace')
    editor.commands.insertContent('Before')
    const { blocks } = await save()
    expect(blocks[0].list).toBeUndefined()
    expect(blocks[0].rawPPr).toContain(style + off)
    expect(blocks[1].originalXml).toBe(paragraph(style))
  })

  it('Backspace drops direct numbering and applying a numbered style gives a plain paragraph its number', async () => {
    const normal = '<w:pStyle w:val="Normal"/>'
    const { editor, save } = await open(
      paragraph(normal + '<w:numPr><w:numId w:val="2"/></w:numPr>') + paragraph(normal, 'Next'),
    )
    editor.commands.keyboardShortcut('Backspace')
    caretIn(editor, 1)
    applyParagraphStyleId(editor, 'Numbered', null)
    const { blocks } = await save()
    expect(blocks[0].list).toBeUndefined()
    expect(blocks[1].list?.numId).toBe('2')
    for (const block of blocks) expect(block.originalXml).not.toContain('<w:numPr>')
  })

  it('tracking a removed number keeps the previous list in the paragraph revision', async () => {
    const { editor, save } = await open()
    editor.storage.trackChanges.enabled = true
    editor.commands.keyboardShortcut('Backspace')
    const [heading] = (await save()).blocks
    expect(heading.pPrChangeInfo?.old).toMatchObject({ type: 'docListItem', numId: '2' })
    expect(heading.list).toBeUndefined()
  })
})

describe('Restart at 1 (context menu)', () => {
  const roman = async (items: string[]) => {
    const numberingXml =
      '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>' +
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
      '<w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1)"/></w:lvl></w:lvlOverride></w:num></w:numbering>'
    const bodyXml = items
      .map(
        (text) =>
          `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`,
      )
      .join('')
    return harness(await buildDocx({ bodyXml, numberingXml }))
  }

  it('a Roman list restarted at four and changed to letters reopens as a, d, e', async () => {
    const h = await roman(['one', 'two', 'three'])
    caretIn(h.editor, 1)
    setNumberingValue(h.ctx, { mode: 'restart', value: 4 })
    editListLevel(h.ctx, { numFmt: 'lowerLetter', lvlText: '%1.' })
    expect(markers(h.editor)).toEqual(['a.', 'd.', 'e.'])
    const saved = await h.save()
    expect(
      computeListMarkers(
        saved.blocks.flatMap(({ list }) => (list ? [list] : [])),
        saved.numbering,
      ),
    ).toEqual(['a.', 'd.', 'e.'])
  })

  it('Restart at 1 keeps Roman numerals and the closing parenthesis after reopening', async () => {
    const h = await roman(['one', 'two'])
    expect(markers(h.editor)).toEqual(['I)', 'II)'])
    caretIn(h.editor, 1)
    restartNumbering(h.ctx)
    const saved = await h.save()
    expect(
      computeListMarkers(
        saved.blocks.flatMap(({ list }) => (list ? [list] : [])),
        saved.numbering,
      ),
    ).toEqual(['I)', 'I)'])
  })

  it('restarts the list at the caret item, live, in the saved numbering and with undo', async () => {
    const h = await harness()
    const numId = allocateListNumId(h.ctx, 'ordered')!
    setItems(h.editor, [
      { text: 'one', numId },
      { text: 'two', numId },
      { text: 'three', numId },
      { text: 'four', numId },
    ])
    expect(markers(h.editor)).toEqual(['1.', '2.', '3.', '4.'])
    caretIn(h.editor, 2)
    restartNumbering(h.ctx)
    const ids = numIds(h.editor)
    expect(ids[0]).toBe(numId)
    expect(ids[1]).toBe(numId)
    expect(ids[2]).not.toBe(numId)
    expect(ids[3]).toBe(ids[2])
    expect(markers(h.editor)).toEqual(['1.', '2.', '1.', '2.'])
    expect(h.statuses).toHaveLength(1)

    const saved = await h.save()
    const xml = await saved.zip.file('word/numbering.xml')!.async('string')
    const restarted = ids[2]!
    expect(xml).toMatch(
      new RegExp(
        `<w:num w:numId="${restarted}"[^>]*>[\\s\\S]*?<w:lvlOverride w:ilvl="0">\\s*<w:startOverride w:val="1"/>`,
      ),
    )
    const document = await saved.zip.file('word/document.xml')!.async('string')
    expect(document.match(/<w:numId w:val="(\d+)"\/>/g)).toEqual([
      `<w:numId w:val="${numId}"/>`,
      `<w:numId w:val="${numId}"/>`,
      `<w:numId w:val="${restarted}"/>`,
      `<w:numId w:val="${restarted}"/>`,
    ])

    h.editor.commands.undo()
    expect(numIds(h.editor)).toEqual([numId, numId, numId, numId])
  })
})

describe('Continue Numbering (context menu)', () => {
  it('joins the caret list to the previous list so the count continues, and saves it', async () => {
    const h = await harness()
    const first = allocateListNumId(h.ctx, 'ordered')!
    const second = String(Number(first) + 100)
    const defs = h.editor.storage.listNumbering.defs as Map<string, NumberingDef>
    defs.set(second, { ...defs.get(first)!, numId: second })
    setItems(h.editor, [
      { text: 'a', numId: first },
      { text: 'b', numId: first },
      'between',
      { text: 'c', numId: second },
      { text: 'd', numId: second },
    ])
    expect(markers(h.editor)).toEqual(['1.', '2.', '1.', '2.'])
    caretIn(h.editor, 3)
    continueNumbering(h.ctx)
    expect(numIds(h.editor)).toEqual([first, first, null, first, first])
    expect(markers(h.editor)).toEqual(['1.', '2.', '3.', '4.'])
    expect(h.statuses).toHaveLength(1)

    const saved = await h.save()
    const document = await saved.zip.file('word/document.xml')!.async('string')
    expect(document.match(/<w:numId w:val="(\d+)"\/>/g)).toEqual(
      Array(4).fill(`<w:numId w:val="${first}"/>`),
    )

    h.editor.commands.undo()
    expect(numIds(h.editor)).toEqual([first, first, null, second, second])
  })

  it('does nothing on the first list of the document', async () => {
    const h = await harness()
    const numId = allocateListNumId(h.ctx, 'ordered')!
    setItems(h.editor, [{ text: 'only', numId }])
    caretIn(h.editor, 0)
    const before = h.editor.state.doc
    continueNumbering(h.ctx)
    expect(h.editor.state.doc).toBe(before)
    expect(h.statuses).toHaveLength(0)
  })
})
