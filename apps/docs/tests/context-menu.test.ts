// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { presetPrompt } from './docs-preset-prompt'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act, nativeRoot, nativeRootEnvironment, render } from './helpers/native-test-ui'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import EditorContextMenu from '../src/web-svelte/ContextMenu.svelte'
import FontDialog from '../src/web-svelte/FontDialog.svelte'
import ParagraphDialog from '../src/web-svelte/ParagraphDialog.svelte'

function createEditor(paraAttrs: Record<string, unknown> = {}): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: 0, ...paraAttrs },
          content: [{ type: 'text', text: 'EVs market research' }],
        },
      ],
    },
  })
}

function select(editor: Editor, from: number, to: number) {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
  )
}

/** Drive a font field: open the shared picker, search for the font, click it once listed. */
async function pickFont(container: Element, dd: HTMLButtonElement, family: string) {
  act(() => dd.click())
  const search = container.querySelector<HTMLInputElement>('.font-field-pop input')!
  act(() => {
    search.value = family
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const row = await vi.waitFor(() => {
    const found = container.querySelector<HTMLElement>(`[data-font-family="${family}"]`)
    expect(found).not.toBeNull()
    return found!
  })
  act(() => row.click())
}

/** Drive a shared Dropdown (gs-dd): open the trigger, click the option by value. */
function pickDropdown(container: Element, dd: HTMLButtonElement, value: string) {
  act(() => dd.click())
  const item = container.querySelector<HTMLButtonElement>(`.gs-dd-item[data-value="${value}"]`)!
  act(() => item.click())
}

const noop = () => {}

function menuProps(editor: Editor, overrides: Record<string, unknown> = {}) {
  return {
    editor,
    aiAvailable: true,
    menu: { x: 10, y: 10 },
    onClose: noop,
    onFontDialog: noop,
    onParagraphDialog: noop,
    onLink: noop,
    onNewComment: noop,
    onViewImage: noop,
    onSaveImageAs: noop,
    onRemoveBackground: noop,
    onEditPicture: noop,
    onAiPreset: noop,
    ...overrides,
  }
}

beforeEach(() => {
  setModuleLang('en')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('EditorContextMenu', () => {
  it('disables selection-dependent items when nothing is selected', () => {
    const editor = createEditor()
    const { container, unmount } = render(EditorContextMenu, { ...menuProps(editor), lang: 'en' })
    const byLabel = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
        (b) => b.querySelector('.ctx-label')?.textContent === label,
      )!
    expect(byLabel('Cut').disabled).toBe(true)
    expect(byLabel('Copy').disabled).toBe(true)
    expect(byLabel('Paste').disabled).toBe(false)
    expect(byLabel('Font…').disabled).toBe(false)
    expect(byLabel('Paragraph…').disabled).toBe(false)
    // Word anchors a comment on the word under a collapsed caret, so this stays live
    expect(byLabel('New Comment').disabled).toBe(false)
    unmount()
    editor.destroy()
  })

  it('disables New Comment when the caret has no word to anchor on', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [{ type: 'docParagraph', attrs: { docxIndex: 0 } }],
      },
    })
    const { container, unmount } = render(EditorContextMenu, { ...menuProps(editor), lang: 'en' })
    const item = [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
      (b) => b.querySelector('.ctx-label')?.textContent === 'New Comment',
    )!
    expect(item.disabled).toBe(true)
    unmount()
    editor.destroy()
  })

  it('enables everything and routes New Comment / Font… when text is selected', () => {
    const editor = createEditor()
    select(editor, 1, 5)
    const onNewComment = vi.fn()
    const onFontDialog = vi.fn()
    const onClose = vi.fn()
    const { container, unmount, remount } = render(EditorContextMenu, {
      ...menuProps(editor, { onNewComment, onFontDialog, onClose }),
      lang: 'en',
    })
    const byLabel = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
        (b) => b.querySelector('.ctx-label')?.textContent === label,
      )!
    expect(byLabel('Cut').disabled).toBe(false)
    expect(byLabel('New Comment').disabled).toBe(false)
    act(() => byLabel('New Comment').click())
    expect(onNewComment).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalled()
    remount()
    act(() => byLabel('Font…').click())
    expect(onFontDialog).toHaveBeenCalledOnce()
    unmount()
    editor.destroy()
  })

  it('sends the selected text to the AI panel for Synonyms', async () => {
    const editor = createEditor()
    select(editor, 1, 4)
    const onAiPreset = vi.fn()
    const { container, unmount } = render(EditorContextMenu, {
      ...menuProps(editor, { onAiPreset }),
      lang: 'en',
    })
    const synonym = [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
      (b) => b.querySelector('.ctx-label')?.textContent === 'Synonyms',
    )!
    expect(synonym.disabled).toBe(false)
    act(() => synonym.click())
    expect(onAiPreset).toHaveBeenCalledOnce()
    expect(onAiPreset).toHaveBeenCalledWith('docs.synonyms')
    // The dock fills the trusted prompt with the selection the launch captured.
    expect(
      editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to),
    ).toBe('EVs')
    expect(await presetPrompt(onAiPreset.mock.calls[0][0], 'EVs')).toContain('EVs')
    unmount()
    editor.destroy()
  })

  it('marks AI-backed items (Synonyms/Translate) with the one AI mark', async () => {
    const editor = createEditor()
    select(editor, 1, 4)
    const { container, unmount } = render(EditorContextMenu, { ...menuProps(editor), lang: 'en' })
    await vi.dynamicImportSettled()
    await vi.waitFor(() =>
      expect(container.querySelectorAll('.gladoffice-ai-mark')).toHaveLength(2),
    )
    const marked = [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')]
      .filter((b) => b.querySelector('.gladoffice-ai-mark'))
      .map((b) => b.querySelector('.ctx-label')?.textContent)
    expect(marked).toEqual(['Synonyms', 'Translate'])
    for (const item of container.querySelectorAll('.ctx-item.gladoffice-ai'))
      expect(item.getAttribute('data-tip')).toBe('Uses your AI provider')
    expect(container.querySelector('.copilot-badge')).toBeNull()
    unmount()
    editor.destroy()
  })
})

describe('FontDialog', () => {
  it('applies font marks to the selection on OK', async () => {
    // Arial is installed: the picker's probe finds it
    vi.stubGlobal(
      'FontFace',
      class {
        constructor(
          _family: string,
          private src: string,
        ) {}
        load() {
          return this.src === 'local("Arial")' ? Promise.resolve(this) : Promise.reject(new Error())
        }
      },
    )
    const editor = createEditor()
    select(editor, 1, 10)
    const { container, unmount } = render(FontDialog, { editor, onClose: noop, lang: 'en' })
    const dds = container.querySelectorAll<HTMLButtonElement>('.gs-dd-btn')
    // Latin font, East Asian font, font style → bold, size → 12
    await pickFont(container, dds[0]!, 'Arial')
    await pickFont(container, dds[1]!, 'Noto Sans SC')
    pickDropdown(container, dds[2]!, 'bold')
    pickDropdown(container, dds[3]!, '12')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    act(() => ok.click())
    expect(editor.isActive('bold')).toBe(true)
    const attrs = editor.getAttributes('docTextStyle')
    expect(attrs.sizeHalfPoints).toBe(24)
    // untouched fields stay as they were
    expect(attrs.color).toBeNull()
    // each picker writes only its own rFonts slot
    expect(attrs.fontAscii).toBe('Arial')
    expect(attrs.font).toBe('Noto Sans SC')
    expect(attrs.eastAsiaFont).toBe('Noto Sans SC')
    unmount()
    editor.destroy()
    vi.unstubAllGlobals()
  })
})

describe('ParagraphDialog', () => {
  it('applies alignment and spacing to the paragraph on OK', () => {
    const editor = createEditor()
    select(editor, 2, 2)
    const { container, unmount } = render(ParagraphDialog, { editor, onClose: noop, lang: 'en' })
    pickDropdown(container, container.querySelector<HTMLButtonElement>('.gs-dd-btn')!, 'center')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    act(() => ok.click())
    expect(editor.getAttributes('docParagraph').align).toBe('center')
    unmount()
    editor.destroy()
  })

  it('resolves visual left/right against the paragraph direction (LTR)', () => {
    const editor = createEditor({ align: 'right' })
    select(editor, 2, 2)
    const { container, unmount } = render(ParagraphDialog, { editor, onClose: noop, lang: 'en' })
    const alignDd = container.querySelector<HTMLButtonElement>('.gs-dd-btn')!
    expect(alignDd.dataset.value).toBe('right')
    pickDropdown(container, alignDd, 'left')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    act(() => ok.click())
    // visual left is the start side in LTR → stored as null
    expect(editor.getAttributes('docParagraph').align).toBeNull()
    unmount()
    editor.destroy()
  })

  it('shows the start side as Right in RTL and stores visual left explicitly', () => {
    const editor = createEditor({ bidi: true })
    select(editor, 2, 2)
    const { container, unmount } = render(ParagraphDialog, { editor, onClose: noop, lang: 'en' })
    const alignDd = container.querySelector<HTMLButtonElement>('.gs-dd-btn')!
    // unset align in an RTL paragraph renders right, so the dialog shows Right
    expect(alignDd.dataset.value).toBe('right')
    pickDropdown(container, alignDd, 'left')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    act(() => ok.click())
    // visual left is the end side in RTL → stored explicitly
    expect(editor.getAttributes('docParagraph').align).toBe('left')
    unmount()
    editor.destroy()
  })

  it('clears the align attr when re-selecting the start side in RTL', () => {
    const editor = createEditor({ bidi: true, align: 'left' })
    select(editor, 2, 2)
    const { container, unmount } = render(ParagraphDialog, { editor, onClose: noop, lang: 'en' })
    const alignDd = container.querySelector<HTMLButtonElement>('.gs-dd-btn')!
    expect(alignDd.dataset.value).toBe('left')
    pickDropdown(container, alignDd, 'right')
    const ok = [...container.querySelectorAll('button')].find((b) => b.textContent === 'OK')!
    act(() => ok.click())
    expect(editor.getAttributes('docParagraph').align).toBeNull()
    unmount()
    editor.destroy()
  })
})

describe('EditorContextMenu picture items', () => {
  const labels = (container: HTMLElement) =>
    [...container.querySelectorAll('.ctx-label')].map((el) => el.textContent)

  it('shows View / Save Image As only when the click landed on a picture', () => {
    const editor = createEditor()
    const plain = render(EditorContextMenu, { ...menuProps(editor), lang: 'en' })
    expect(labels(plain.container)).not.toContain('View Image')
    plain.unmount()

    const onViewImage = vi.fn()
    const onSaveImageAs = vi.fn()
    const src = 'data:image/png;base64,AAAA'
    const { container, unmount, remount } = render(EditorContextMenu, {
      ...menuProps(editor, { menu: { x: 10, y: 10, imageSrc: src }, onViewImage, onSaveImageAs }),
      lang: 'en',
    })
    const names = labels(container)
    expect(names.slice(0, 2)).toEqual(['View Image', 'Save Image As…'])
    const byLabel = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
        (b) => b.querySelector('.ctx-label')?.textContent === label,
      )!
    byLabel('View Image').click()
    remount()
    byLabel('Save Image As…').click()
    expect(onViewImage).toHaveBeenCalledWith(src)
    expect(onSaveImageAs).toHaveBeenCalledWith(src)
    unmount()
  })

  it.each([
    ['', ['View Image', 'Save Image As…', 'Cut']],
    [
      '<w:drawing><pic:pic></pic:pic></w:drawing>',
      [
        'View Image',
        'Save Image As…',
        'Remove Background',
        'Edit image',
        'Edit image in a new tab',
        'Cut',
      ],
    ],
  ])(
    'a run picture offers the picture editors and the linked tab only with a DrawingML picture (%s)',
    (xml, expected) => {
      const src = 'data:image/png;base64,AAAA'
      const editor = new Editor({
        element: document.createElement('div'),
        extensions: editorExtensions,
        content: {
          type: 'doc',
          content: [
            {
              type: 'docParagraph',
              attrs: { docxIndex: 0 },
              content: [
                { type: 'text', text: 'Logo ' },
                { type: 'docInlineImage', attrs: { dataUrl: src, widthPx: 20, heightPx: 20, xml } },
              ],
            },
          ],
        },
      })
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)))
      const { container, unmount } = render(EditorContextMenu, {
        ...menuProps(editor, {
          menu: { x: 10, y: 10, imageSrc: src },
          onEditPictureInTab: () => {},
        }),
        lang: 'en',
      })
      expect(labels(container).slice(0, expected.length)).toEqual(expected)
      unmount()
    },
  )
})

describe('EditorContextMenu — Word hyperlink / field items', () => {
  const byLabel = (container: Element, label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
      (b) => b.querySelector('.ctx-label')?.textContent === label,
    )
  const labels = (container: Element) =>
    [...container.querySelectorAll('.ctx-label')].map((el) => el.textContent)

  function linkEditor() {
    return new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: 0 },
            content: [
              { type: 'text', text: 'see ' },
              {
                type: 'text',
                text: 'the site',
                marks: [{ type: 'link', attrs: { href: 'https://example.com/a' } }],
              },
              { type: 'text', text: ' now' },
            ],
          },
        ],
      },
    })
  }

  it('replaces Hyperlink… with Edit / Open / Copy / Remove on a link run', () => {
    const editor = linkEditor()
    const onOpenLink = vi.fn()
    const onLink = vi.fn()
    const writeText = vi.fn(() => Promise.resolve())
    Object.assign(navigator, { clipboard: { writeText } })
    // "see " = 1..5, link = 5..13; the pointer position is what counts, not the caret
    const { container, unmount, remount } = render(EditorContextMenu, {
      ...menuProps(editor, { menu: { x: 10, y: 10, pos: 8 }, onOpenLink, onLink }),
      lang: 'en',
    })
    const names = labels(container)
    expect(names).not.toContain('Hyperlink…')
    expect(names.slice(-5)).toEqual([
      'Edit Hyperlink…',
      'Open Hyperlink',
      'Copy Hyperlink',
      'Remove Hyperlink',
      'New Comment',
    ])
    act(() => byLabel(container, 'Open Hyperlink')!.click())
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com/a')
    remount()
    act(() => byLabel(container, 'Copy Hyperlink')!.click())
    expect(writeText).toHaveBeenCalledWith('https://example.com/a')
    remount()
    act(() => byLabel(container, 'Edit Hyperlink…')!.click())
    expect(onLink).toHaveBeenCalledOnce()
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([5, 13])
    remount()
    act(() => byLabel(container, 'Remove Hyperlink')!.click())
    expect(editor.state.doc.textContent).toBe('see the site now')
    expect(editor.state.doc.nodeAt(6)!.marks).toHaveLength(0)
    unmount()
    editor.destroy()
  })

  it('offers only Open / Copy on a TOC entry and keeps Hyperlink… off links', () => {
    const editor = linkEditor()
    const toc = render(EditorContextMenu, {
      ...menuProps(editor, {
        menu: { x: 10, y: 10, pos: 2, link: { href: '#_Toc1', toc: true, tocTitle: 'Intro' } },
        onOpenLink: () => {},
      }),
      lang: 'en',
    })
    expect(byLabel(toc.container, 'Edit Hyperlink…')!.disabled).toBe(true)
    expect(byLabel(toc.container, 'Open Hyperlink')!.disabled).toBe(false)
    expect(byLabel(toc.container, 'Remove Hyperlink')!.disabled).toBe(true)
    toc.unmount()

    const plain = render(EditorContextMenu, {
      ...menuProps(editor, { menu: { x: 10, y: 10, pos: 2 } }),
      lang: 'en',
    })
    expect(labels(plain.container)).toContain('Hyperlink…')
    expect(labels(plain.container)).not.toContain('Open Hyperlink')
    plain.unmount()
    editor.destroy()
  })

  it('adds Toggle Field Codes and Edit Field… on an inline field', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: 0 },
            content: [
              { type: 'text', text: 'Page ' },
              {
                type: 'text',
                text: '7',
                marks: [{ type: 'instrField', attrs: { instr: 'PAGE' } }],
              },
            ],
          },
        ],
      },
    })
    const onEditField = vi.fn()
    const onUpdateFields = vi.fn()
    const { container, unmount, remount } = render(EditorContextMenu, {
      ...menuProps(editor, { menu: { x: 10, y: 10, pos: 6 }, onEditField, onUpdateFields }),
      lang: 'en',
    })
    const names = labels(container)
    const at = names.indexOf('Update Field')
    expect(names.slice(at, at + 3)).toEqual(['Update Field', 'Toggle Field Codes', 'Edit Field…'])
    act(() => byLabel(container, 'Edit Field…')!.click())
    expect(onEditField).toHaveBeenCalledWith(expect.objectContaining({ instr: 'PAGE', from: 6 }))
    remount()
    act(() => byLabel(container, 'Toggle Field Codes')!.click())
    expect(editor.view.dom.querySelector('.doc-field-code')?.textContent).toBe('{ PAGE }')
    unmount()
    editor.destroy()
  })
})

describe('Edit Hyperlink… in the Docs root', () => {
  it('right-click › Edit Hyperlink… changes the address and text in the Link dialog, saves the new w:hyperlink target, and one undo restores the link', async () => {
    nativeRootEnvironment()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('Unexpected network request'))),
    )
    // jsdom has no hit testing: the right-click's floating-picture probe finds nothing there
    for (const [name, value] of [
      ['caretRangeFromPoint', () => null],
      ['elementsFromPoint', () => []],
    ] as const) {
      Object.defineProperty(document, name, { configurable: true, value })
      onTestFinished(() => {
        Reflect.deleteProperty(document, name)
      })
    }
    const view = await nativeRoot()
    const editor = view.controller.editor
    const paragraph = editor.schema.nodeFromJSON({
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'see ' },
        {
          type: 'text',
          text: 'the site',
          marks: [{ type: 'link', attrs: { href: 'https://example.com/a' } }],
        },
        { type: 'text', text: ' now' },
      ],
    })
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, paragraph)
        .setMeta('addToHistory', false),
    )
    editor.commands.setTextSelection(2)
    editor.view.dispatch(closeHistory(editor.state.tr))
    flushSync()
    const before = editor.state.doc
    const links = () => {
      const found: { text: string; href: unknown }[] = []
      editor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link')
        if (node.isText && mark) found.push({ text: node.text!, href: mark.attrs.href })
      })
      return found
    }
    // jsdom has no layout: the pointer lands inside the link ("see " = 1..5, link = 5..13)
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 8, inside: -1 })
    const anchor = editor.view.dom.querySelector<HTMLAnchorElement>('a[href]')!
    expect(anchor.textContent).toBe('the site')
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 40,
      clientY: 20,
    })
    anchor.dispatchEvent(event)
    flushSync()
    expect(event.defaultPrevented).toBe(true)
    const edit = await vi.waitFor(() => {
      const found = [...document.querySelectorAll<HTMLButtonElement>('.ctx-item')].find(
        (item) => item.querySelector('.ctx-label')?.textContent === 'Edit Hyperlink…',
      )
      expect(found).toBeDefined()
      return found!
    })
    act(() => edit.click())
    const dialog = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[role="dialog"]')
      expect(found?.getAttribute('aria-label')).toBe('Edit Hyperlink')
      return found!
    })
    const [text, address] = dialog.querySelectorAll<HTMLInputElement>('input')
    expect(text!.value).toBe('the site')
    expect(address!.value).toBe('https://example.com/a')
    act(() => {
      text!.value = 'our site'
      text!.dispatchEvent(new Event('input', { bubbles: true }))
      address!.value = 'https://example.com/b'
      address!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const apply = dialog.querySelector<HTMLButtonElement>('[data-command="dialog.insert-link"]')!
    expect(apply.textContent).toBe('Apply')
    act(() => apply.click())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(links()).toEqual([{ text: 'our site', href: 'https://example.com/b' }])
    expect(editor.state.doc.textContent).toBe('see our site now')
    const parts = unzipSync((await view.controller.serializeDocument()).bytes)
    const documentXml = strFromU8(parts['word/document.xml']!)
    const rels = strFromU8(parts['word/_rels/document.xml.rels']!)
    const rId = /<w:hyperlink [^>]*r:id="([^"]+)"[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*our site/.exec(
      documentXml,
    )?.[1]
    expect(rId).toBeTruthy()
    expect(rels).toMatch(
      new RegExp(`<Relationship [^>]*Id="${rId}"[^>]*Target="https://example.com/b"`),
    )
    expect(rels).not.toContain('https://example.com/a')
    expect(documentXml).not.toContain('the site')
    editor.commands.undo()
    flushSync()
    expect(editor.state.doc.eq(before)).toBe(true)
    expect(links()).toEqual([{ text: 'the site', href: 'https://example.com/a' }])
    expect(fetch).not.toHaveBeenCalled()
  })
})
