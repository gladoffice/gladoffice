// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const TOC =
  '<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr>' +
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText> TOC \\o "1-3" \\h </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:hyperlink w:anchor="_Toc1"><w:r><w:t>Old title</w:t></w:r>' +
  '<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText> PAGEREF _Toc1 \\h </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:hyperlink></w:p>'

const FORMULA =
  '<w:p><m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num>' +
  '<m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath></w:p>'

describe('protected field and formula editing', () => {
  it('double-click edits visible text and round-trips through targeted XML patches', async () => {
    const source = await buildDocx({ bodyXml: TOC + FORMULA })
    const parsed = await parseDocx(source)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })

    const field = editor.view.dom.querySelector('.doc-protected-field') as HTMLElement
    const title = field.querySelector('.doc-toc-title') as HTMLElement
    const page = field.querySelector('.doc-toc-page') as HTMLElement
    expect(title.getAttribute('contenteditable')).toBe('false')
    title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    expect(field.draggable).toBe(false)
    title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
    expect(title.getAttribute('contenteditable')).toBe('true')
    title.textContent = 'New & title'
    page.textContent = '12'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))

    const formula = editor.view.dom.querySelector('.doc-protected-formula') as HTMLElement
    const tokens = Array.from(formula.querySelectorAll<HTMLElement>('.doc-formula-token'))
    expect(formula.draggable).toBe(true)
    tokens[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
    expect(tokens[0].getAttribute('contenteditable')).toBe('true')
    tokens[0].textContent = 'x'
    tokens[1].textContent = 'y + 1'
    tokens[0].dispatchEvent(new Event('input', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))

    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(2)
    const reparsed = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    expect(reparsed.blocks[0].fieldDisplay).toMatchObject({
      left: 'New & title',
      right: '12',
    })
    expect(reparsed.blocks[1].formulaDisplay?.tokens).toEqual(['x', 'y + 1'])
    expect(reparsed.blocks[0].originalXml).toContain(' TOC \\o "1-3" \\h ')
    expect(reparsed.blocks[1].originalXml).toContain('<m:f><m:num>')
    editor.destroy()
  })

  it('double-click puts the caret into a text of several formatted runs, so typing edits it', async () => {
    const text = (words: string, props = '') =>
      `<w:r>${props}<w:t xml:space="preserve">${words}</w:t></w:r>`
    const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml:
          `<w:p>${text('Table ')}${mark('begin')}<w:r><w:instrText> DOCPROPERTY Table </w:instrText></w:r>` +
          `${mark('separate')}${text('2', '<w:rPr><w:b/></w:rPr>')}${mark('end')}${text('. Headcount')}</w:p>`,
      }),
    )
    const element = document.body.appendChild(document.createElement('div'))
    const editor = new Editor({
      element,
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    try {
      const field = editor.view.dom.querySelector<HTMLElement>('.doc-field-text')!
      const bold = [...field.querySelectorAll('span')].find((span) => span.textContent === '2')!
      bold.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      bold.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
      expect(field.getAttribute('contenteditable')).toBe('true')
      expect(document.activeElement).toBe(field)
    } finally {
      editor.destroy()
      element.remove()
    }
  })

  const CAPTION =
    '<w:p><w:r><w:t xml:space="preserve">Table </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    '<w:r><w:instrText> DOCPROPERTY Table </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    '<w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>. Budget</w:t></w:r></w:p>'
  const BOX =
    '<w:p><w:r><w:t>Beside the box</w:t></w:r><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
    '<mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="3000000" cy="1000000"/>' +
    '<a:graphic><a:graphicData><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
    '<wps:spPr><a:xfrm><a:ext cx="3000000" cy="1000000"/></a:xfrm></wps:spPr>' +
    '<wps:txbx><w:txbxContent><w:p><w:r><w:t>In the box</w:t></w:r></w:p></w:txbxContent></wps:txbx>' +
    '</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r></w:p>'
  const AFTER = '<w:p><w:r><w:t>After</w:t></w:r></w:p>'
  async function onPage(bodyXml: string, act: (editor: Editor) => void | Promise<void>) {
    const { blocks } = await parseDocx(await buildDocx({ bodyXml }))
    const element = document.body.appendChild(document.createElement('div'))
    const editor = new Editor({
      element,
      extensions: editorExtensions,
      content: blocksToPmDoc(blocks) as never,
    })
    try {
      await act(editor)
    } finally {
      editor.destroy()
      element.remove()
    }
  }
  const press = (target: Element, ...types: string[]) => {
    for (const type of types)
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }))
  }
  const keyOn = (target: Element, type: string, key: string) => {
    const charCode = type === 'keypress' ? key.charCodeAt(0) : 0
    const init = { key, charCode, keyCode: key === 'Enter' ? 13 : charCode }
    target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }))
  }
  const kinds = (editor: Editor) => editor.state.doc.children.map((node) => node.type.name)

  it('a double-click on the text of a text box puts the focus into the box', () =>
    onPage(BOX, (editor) => {
      const box = editor.view.dom.querySelector('.doc-textbox')!
      press(box, 'mousedown', 'dblclick')
      expect(document.activeElement).toBe(box.querySelector('.doc-textbox-editor'))
    }))

  it('one click puts the caret into the text of a field block, and Enter there starts a line below it', () =>
    onPage(CAPTION + AFTER, (editor) => {
      const text = editor.view.dom.querySelector<HTMLElement>('.doc-field-text')!
      press(text, 'mousedown', 'mouseup', 'click')
      expect(document.activeElement).toBe(text)
      text.textContent = 'Table 2. Budgets'
      text.dispatchEvent(new Event('input', { bubbles: true }))
      keyOn(text, 'keydown', 'Enter')
      expect(kinds(editor)).toEqual(['docProtected', 'docParagraph', 'docParagraph'])
      expect(editor.state.doc.child(0).attrs.fieldDisplay.left).toBe('Table 2. Budgets')
      expect(editor.state.selection.$from.index(0)).toBe(1)
      expect(document.activeElement).toBe(editor.view.dom)
    }))

  it('one click leaves the text alone where the document cannot be edited', () =>
    onPage(CAPTION, (editor) => {
      editor.setEditable(false)
      const text = editor.view.dom.querySelector<HTMLElement>('.doc-field-text')!
      press(text, 'mousedown', 'mouseup', 'click', 'dblclick')
      expect(text.getAttribute('contenteditable')).toBe('false')
    }))

  it('typing while a block with text is selected goes on a line of its own, typed or composed', async () => {
    for (const block of [BOX, CAPTION, TOC])
      for (const type of ['keypress', 'compositionstart'])
        await onPage(block + AFTER, (editor) => {
          const before = editor.state.doc.child(0)
          editor.commands.setNodeSelection(0)
          if (type === 'keypress') keyOn(editor.view.dom, type, 'n')
          else editor.view.dom.dispatchEvent(new CompositionEvent(type, { bubbles: true }))
          expect(kinds(editor)).toEqual(['docProtected', 'docParagraph', 'docParagraph'])
          expect(editor.state.doc.child(0).eq(before)).toBe(true)
          expect(editor.state.doc.child(1).textContent).toBe(type === 'keypress' ? 'n' : '')
          expect(editor.state.selection.$from.index(0)).toBe(1)
        })
  })

  describe('a composition over a selected caption', () => {
    const compose = (editor: Editor, type: 'compositionstart' | 'compositionend') =>
      editor.view.dom.dispatchEvent(new CompositionEvent(type, { bubbles: true }))
    /** typed later than the time in which the history joins what follows */
    const put = ({ view }: Editor, text: string) => {
      const { compositionID } = (view as unknown as { input: { compositionID: number } }).input
      const later = view.state.tr.setTime(Date.now() + 5000).setMeta('composition', compositionID)
      view.dispatch(later.insertText(text))
    }
    /** the editor has read the end of the composition and what followed from it */
    const settled = () => new Promise((resolve) => setTimeout(resolve, 100))
    const start = (editor: Editor, isTracked = false) => {
      editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1))
      const before = editor.state.doc
      if (isTracked) editor.storage.trackChanges.enabled = true
      editor.commands.setNodeSelection(0)
      compose(editor, 'compositionstart')
      expect(kinds(editor)).toHaveLength(before.childCount + 1)
      return before
    }

    it.each([false, true])(
      'cancelled leaves no line, for Redo neither (Track Changes: %s)',
      (isTracked) =>
        onPage(CAPTION + AFTER, async (editor) => {
          const before = start(editor, isTracked)
          compose(editor, 'compositionend')
          await settled()
          const isBefore = () => {
            expect(editor.state.doc.eq(before)).toBe(true)
            expect(editor.state.selection.toJSON()).toEqual({ type: 'node', anchor: 0 })
          }
          isBefore()
          expect(editor.commands.redo()).toBe(false)
          isBefore()
          // the edit before it is the next that Undo takes, and Redo brings back
          editor.commands.undo()
          expect(editor.state.doc.textContent).toBe('After')
          editor.commands.redo()
          expect(editor.state.doc.eq(before)).toBe(true)
        }),
    )

    it.each([false, true])(
      'finished is one step of Undo and Redo with its line (Track Changes: %s)',
      (isTracked) =>
        onPage(CAPTION + AFTER, async (editor) => {
          const before = start(editor, isTracked)
          put(editor, '日本')
          compose(editor, 'compositionend')
          await settled()
          const typed = editor.state.doc
          expect(typed.child(1).textContent).toBe('日本')
          expect(!!typed.child(1).attrs.paraMarkIns).toBe(isTracked)
          const file = await parseDocx(await buildDocx({ bodyXml: CAPTION + AFTER }))
          const plan = pmDocToSavePlan(editor.getJSON() as PmNode, file.blocks)
          const { blocks } = await parseDocx(await saveDocx(file, plan.saveBlocks))
          const texts = blocks.map((block) => block.fieldDisplay?.left ?? block.runs?.[0]?.text)
          expect(texts.filter(Boolean)).toEqual(['Table 2. Budget', '日本', 'After!'])
          editor.commands.undo()
          expect(editor.state.doc.eq(before)).toBe(true)
          editor.commands.redo()
          expect(editor.state.doc.eq(typed)).toBe(true)
        }),
    )

    it('ended by a click in an empty line keeps its text, and that line', () =>
      onPage(CAPTION + '<w:p/>' + AFTER, async (editor) => {
        start(editor)
        put(editor, '日本')
        compose(editor, 'compositionend')
        editor.commands.setTextSelection(editor.state.doc.content.size - 9)
        expect(editor.state.selection.$from.parent.content.size).toBe(0)
        await settled()
        expect(editor.state.doc.children.map((node) => node.textContent)).toEqual([
          '',
          '日本',
          '',
          'After!',
        ])
      }))

    it('cancelled by a click elsewhere takes its line away and leaves the caret there', () =>
      onPage(CAPTION + '<w:p/>' + AFTER, async (editor) => {
        const before = start(editor)
        compose(editor, 'compositionend')
        editor.commands.setTextSelection(editor.state.doc.content.size - 3)
        await settled()
        expect(editor.state.doc.eq(before)).toBe(true)
        expect(editor.state.selection.from).toBe(before.content.size - 3)
      }))

    it('cancelled after another edit takes only its own line away', () =>
      onPage(CAPTION + AFTER, async (editor) => {
        start(editor)
        editor.view.dispatch(editor.state.tr.insertText('?', editor.state.doc.content.size - 1))
        compose(editor, 'compositionend')
        await settled()
        expect(editor.state.doc.children.map((node) => node.textContent)).toEqual(['', 'After!?'])
      }))

    it('cancelled and begun again in its line keeps the text of the second', () =>
      onPage(CAPTION + AFTER, async (editor) => {
        start(editor)
        compose(editor, 'compositionend')
        compose(editor, 'compositionstart')
        await settled()
        put(editor, '日本')
        compose(editor, 'compositionend')
        await settled()
        expect(editor.state.doc.child(1).textContent).toBe('日本')
      }))
  })

  it('saving commits a field only after input and releases its old key handler', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: TOC }))
    const editor = new Editor({
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    try {
      const title = editor.view.dom.querySelector<HTMLElement>('.doc-toc-title')!
      title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      const enter = () => new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
      expect(title.dispatchEvent(enter())).toBe(false)
      title.textContent = 'Renamed chapter'
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
      expect(editor.state.doc.firstChild!.attrs.fieldDisplay.left).toBe('Old title')

      title.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new Event('ai-docs-commit-tables'))
      expect(editor.state.doc.firstChild!.attrs.fieldDisplay.left).toBe('Renamed chapter')
      expect(title.dispatchEvent(enter())).toBe(true)
    } finally {
      editor.destroy()
    }
  })

  it('keeps untouched field and formula blocks byte-stable', async () => {
    const source = await buildDocx({ bodyXml: TOC + FORMULA })
    const parsed = await parseDocx(source)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    expect(saved).toEqual(source)
    editor.destroy()
  })

  it('text-field passthrough carries run face/size and preserves spaces (public issue #118)', async () => {
    const rpr =
      '<w:rPr><w:rFonts w:ascii="\u5b8b\u4f53" w:eastAsia="\u5b8b\u4f53"/><w:sz w:val="24"/></w:rPr>'
    const bodyXml =
      `<w:p><w:pPr><w:jc w:val="left"/>${rpr}</w:pPr>` +
      `<w:r>${rpr}<w:t>\u9636\u8d70\u5230\u6cb3</w:t></w:r>` +
      `<w:r>${rpr}<w:t xml:space="preserve">     </w:t></w:r>` +
      `<w:r>${rpr}<w:fldChar w:fldCharType="begin"/></w:r>` +
      `<w:r>${rpr}<w:instrText xml:space="preserve"> INCLUDEPICTURE "/tmp/x.jpeg" \\* MERGEFORMATINET </w:instrText></w:r>` +
      `<w:r>${rpr}<w:fldChar w:fldCharType="end"/></w:r>` +
      `<w:r>${rpr}<w:t>\u5cb8\u8fb9</w:t></w:r></w:p>`
    const parsed = await parseDocx(await buildDocx({ bodyXml }))
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const el = editor.view.dom.querySelector<HTMLElement>('.doc-field-text')!
    expect(el).toBeTruthy()
    // mid-paragraph space run must survive into the DOM (pre-wrap keeps it)
    expect(el.textContent).toContain('\u6cb3     \u5cb8')
    expect(el.style.fontSize).toBe('12pt')
    expect(el.style.getPropertyValue('--doc-line-factor')).toBe('1.2969')
    expect(el.style.lineHeight).toContain('--doc-line-grid')
    expect(el.style.textAlign).toBe('left')
    // inline: prosemirror-view injects a higher-specificity white-space:normal
    expect(el.style.whiteSpace).toBe('pre-wrap')
    editor.destroy()
  })
})
