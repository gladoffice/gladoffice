// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { LANGS } from '@gladoffice/i18n'
import {
  generateCaptionXml,
  generateTocFieldXml,
  type Block,
  type SourceInfo,
} from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import References from '../src/web-svelte/References.svelte'
import type { ReferencesProps } from '../src/web-svelte/references-props'
import { nextCaptionNumber } from '../src/renderer/references-actions'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'

vi.mock('react', () => {
  throw new Error('Svelte References must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})
const heading = (text: string, level = 1): JSONContent => ({
  type: 'docHeading',
  attrs: { level },
  content: [{ type: 'text', text }],
})
const paragraph = (text = ''): JSONContent => ({
  type: 'docParagraph',
  content: text ? [{ type: 'text', text }] : [],
})
function makeEditor(
  content: JSONContent[] = [heading('Chapter'), heading('Section', 2), paragraph('Body')],
) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function ui(overrides: Partial<ReferencesProps> = {}) {
  const props: ReferencesProps = createComponentProps({
    editor: makeEditor(),
    lang: 'en',
    hasDoc: true,
    canEdit: true,
    readOnly: false,
    documentKey: {},
    blocks: [],
    dropdown: null,
    sources: [],
    zoteroAvailable: false,
    zoteroNoteFields: false,
    setDropdown: (update: (previous: string | null) => string | null) => {
      props.dropdown = update(props.dropdown)
    },
    onInsertNote: vi.fn(),
    onAddSource: vi.fn((source: SourceInfo) => {
      props.sources = [...props.sources, source]
    }),
    onAlert: vi.fn(),
    onZoteroCommand: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(References, { target, props })
  flushSync()
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  disposers.unshift(dispose)
  const button = (key: StringKey, scope: ParentNode = target) =>
    scope.querySelector<HTMLButtonElement>(`[data-reference-command="${key}"]`) ??
    [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === translate(props.lang, key),
    )!
  const click = async (key: StringKey) => {
    button(key).click()
    await tick()
  }
  const dialog = () => target.querySelector<HTMLElement>('[role="dialog"]')!
  const field = (key: StringKey) =>
    [...dialog().querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].find(
      (element) => element.getAttribute('aria-label') === translate(props.lang, key),
    )!
  return { props, target, button, click, dialog, field, dispose }
}
async function value(element: HTMLInputElement | HTMLSelectElement, text: string) {
  element.value = text
  element.dispatchEvent(
    new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
  )
  await tick()
}
function generated(editor: Editor) {
  const nodes: JSONContent[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docProtected') nodes.push(node.toJSON())
  })
  return nodes
}
function key(element: HTMLElement, key: string, options: KeyboardEventInit = {}) {
  element.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  )
  flushSync()
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

it('Docs Svelte References inserts and updates TOC fields with matching page numbers', async () => {
  const view = ui({ headingPages: () => [2, 5] })
  await view.click('ribbonToc')
  expect(generated(view.props.editor).map((node) => node.attrs?.fieldDisplay)).toEqual([
    { kind: 'tocLine', left: 'Chapter', right: '2', level: 1 },
    { kind: 'tocLine', left: 'Section', right: '5', level: 2 },
  ])
  expect(generated(view.props.editor)[0]!.attrs?.genXml).toContain(' TOC ')
  view.props.editor.view.dispatch(closeHistory(view.props.editor.state.tr))
  view.props.headingPages = () => [9]
  await view.click('ribbonTocUpdate')
  expect(generated(view.props.editor).map((node) => node.attrs?.fieldDisplay.right)).toEqual([
    '',
    '',
  ])
  expect(view.props.editor.commands.undo()).toBe(true)
  expect(generated(view.props.editor).map((node) => node.attrs?.fieldDisplay.right)).toEqual([
    '2',
    '5',
  ])
})

it('Docs Svelte References preserves an original TOC trailing page break on update', async () => {
  const xml = generateTocFieldXml([
    { level: 1, text: 'Old chapter' },
    { level: 2, text: 'Old section' },
  ])
  xml[1] = xml[1]!.replace('</w:p>', '<w:r><w:br w:type="page"/></w:r></w:p>')
  const blocks = xml.map((originalXml, index) => ({ docxIndex: index, originalXml })) as Block[]
  const editor = makeEditor([
    heading('Updated'),
    ...xml.map((_, docxIndex) => ({
      type: 'docProtected',
      attrs: { docxIndex, blockType: 'passthrough', label: 'Original TOC' },
    })),
    paragraph(),
  ])
  const view = ui({ editor, blocks, headingPages: () => [7] })
  await view.click('ribbonTocUpdate')
  const nodes = generated(editor)
  expect(nodes.map((node) => node.attrs?.fieldDisplay.kind)).toEqual(['tocLine', 'pageBreak'])
  expect(nodes[0]!.attrs?.fieldDisplay).toMatchObject({ left: 'Updated', right: '7' })
  expect(nodes[1]!.attrs?.genXml).toContain('w:type="page"')
})

it('Docs Svelte References reports missing headings TOC sources and index terms', async () => {
  const view = ui({ editor: makeEditor([paragraph('No headings')]) })
  const before = view.props.editor.getJSON()
  await view.click('ribbonToc')
  await view.click('ribbonBibliography')
  await view.click('ribbonIndex')
  await view.click('ribbonInsertIndex')
  expect(view.props.editor.getJSON()).toEqual(before)
  view.props.editor.commands.setContent({ type: 'doc', content: [heading('Heading')] })
  await view.click('ribbonTocUpdate')
  expect(vi.mocked(view.props.onAlert!).mock.calls.map(([text]) => text)).toEqual(
    ['ribbonTocNoHeadings', 'ribbonNoSources', 'ribbonNoIndexEntries', 'ribbonTocNotFound'].map(
      (key) => translate('en', key as StringKey),
    ),
  )
})

it('Docs Svelte References inserts notes citations and ordered bibliographies', async () => {
  const sources: SourceInfo[] = [
    {
      tag: 'a',
      type: 'Book',
      author: 'Alice',
      title: 'First work',
      year: '2026',
      publisher: 'Publisher',
    },
    { tag: 'b', type: 'Report', author: 'Bob', title: 'Second work', year: '2025' },
  ]
  const view = ui({ sources })
  await view.click('ribbonFootnote')
  await view.click('ribbonEndnote')
  expect(view.props.onInsertNote).toHaveBeenNthCalledWith(1, 'footnote')
  expect(view.props.onInsertNote).toHaveBeenNthCalledWith(2, 'endnote')
  await view.click('ribbonCitation')
  view.target.querySelector<HTMLButtonElement>('[data-source-tag="a"]')!.click()
  await tick()
  expect(view.props.editor.getText()).toContain('(Alice, 2026)')
  expect(view.props.dropdown).toBeNull()
  await view.click('ribbonBibliography')
  expect(view.props.editor.getText()).toContain('References')
  expect(view.props.editor.getText()).toContain('Alice. (2026). First work. Publisher.')
  expect(view.props.editor.getText().indexOf('First work')).toBeLessThan(
    view.props.editor.getText().indexOf('Second work'),
  )
})

it('Docs Svelte References creates every source type with trimmed unique tags', async () => {
  const view = ui()
  for (const type of ['Book', 'JournalArticle', 'InternetSite', 'Report', 'Misc']) {
    await view.click('ribbonCitation')
    await view.click('ribbonAddNewSource')
    expect(view.button('ribbonAdd', view.dialog()).disabled).toBe(true)
    await value(view.field('ribbonSourceType'), type)
    await value(view.field('ribbonSourceAuthor'), ' Alice ')
    await value(view.field('ribbonSourceTitle'), ' Work ')
    await value(view.field('ribbonSourceYear'), ' 2026 ')
    await value(
      view.field(
        type === 'JournalArticle'
          ? 'ribbonSourceJournalName'
          : type === 'InternetSite'
            ? 'ribbonSourceSiteName'
            : 'ribbonSourcePublisher',
      ),
      ' Publisher ',
    )
    if (type === 'InternetSite')
      await value(view.field('ribbonLinkAddress'), ' https://example.test/work ')
    await view.click('ribbonAdd')
    expect(view.dialog()).toBeNull()
  }
  expect(view.props.sources.map((source) => source.tag)).toEqual([
    'Alice2026',
    'Alice2026_2',
    'Alice2026_3',
    'Alice2026_4',
    'Alice2026_5',
  ])
  expect(view.props.sources[2]).toMatchObject({
    type: 'InternetSite',
    author: 'Alice',
    title: 'Work',
    year: '2026',
    publisher: 'Publisher',
    url: 'https://example.test/work',
  })
})

it('Docs Svelte References numbers caption labels from existing sequence fields', async () => {
  const xml = generateCaptionXml('Table', 1, 'Existing')
  const editor = makeEditor([
    { type: 'docProtected', attrs: { docxIndex: 0, blockType: 'passthrough' } },
    { type: 'docProtected', attrs: { genXml: generateCaptionXml('Table', 2, 'Second') } },
    paragraph(),
  ])
  const view = ui({ editor, blocks: [{ docxIndex: 0, originalXml: xml }] as Block[] })
  await view.click('ribbonCaption')
  await value(view.field('ribbonCaptionLabel'), 'ribbonCaptionTable')
  expect((view.field('ribbonCaption') as HTMLInputElement).placeholder).toBe(
    translate('en', 'ribbonCaptionPh', { label: 'Table', n: 3 }),
  )
  await value(view.field('ribbonCaption'), ' Results ')
  await view.click('ribbonInsert')
  expect(generated(editor).at(-1)?.attrs?.fieldDisplay.left).toBe('Table 3 Results')
  expect(generated(editor).at(-1)?.attrs?.genXml).toContain(' SEQ Table ')
  expect(editor.commands.undo()).toBe(true)
  expect(generated(editor)).toHaveLength(2)
})

it('Docs Svelte References marks selected text and inserts a unique sorted index', async () => {
  const editor = makeEditor([paragraph('Alpha Beta')])
  editor.commands.setTextSelection({ from: 1, to: 6 })
  const view = ui({ editor })
  await view.click('ribbonIndex')
  await view.click('ribbonMarkEntry')
  expect(view.field('ribbonMarkEntryPh').value).toBe('Alpha')
  key(view.field('ribbonMarkEntryPh'), 'Enter', { isComposing: true })
  expect(view.dialog()).not.toBeNull()
  await value(view.field('ribbonMarkEntryPh'), ' Alpha ')
  await view.click('appOk')
  editor.commands.insertContent([
    { type: 'docXeMark', attrs: { term: 'Zulu' } },
    { type: 'docXeMark', attrs: { term: 'Alpha' } },
  ])
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  await view.click('ribbonIndex')
  await view.click('ribbonInsertIndex')
  expect(generated(editor).map((node) => node.attrs?.fieldDisplay.left)).toEqual(['Alpha', 'Zulu'])
  expect(generated(editor)[0]?.attrs?.genXml).toContain(' INDEX ')
})

it.each(['readOnly', 'canEdit', 'hasDoc', 'editor'] as const)(
  'Docs Svelte References rechecks permissions in already open menus and dialogs: %s',
  async (permission) => {
    const view = ui({
      sources: [{ tag: 'a', type: 'Book', author: '', title: 'Source', year: '' }],
    })
    await view.click('ribbonCitation')
    const citation = view.target.querySelector<HTMLButtonElement>('[data-source-tag="a"]')!
    const before = view.props.editor.getJSON()
    if (permission === 'editor') view.props.editor.setEditable(false)
    else if (permission === 'readOnly') view.props.readOnly = true
    else view.props[permission] = false
    await tick()
    citation.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await view.click('ribbonFootnote')
    expect(view.props.editor.getJSON()).toEqual(before)
    expect(view.props.onInsertNote).not.toHaveBeenCalled()
    view.props.editor.setEditable(true)
    view.props.readOnly = false
    view.props.canEdit = true
    view.props.hasDoc = true
    await tick()
    await view.click('ribbonCaption')
    await value(view.field('ribbonCaption'), 'Blocked caption')
    view.props.canEdit = false
    await tick()
    key(view.field('ribbonCaption'), 'Enter')
    expect(view.props.editor.getJSON()).toEqual(before)
    expect(view.button('ribbonInsert', view.dialog()).disabled).toBe(true)
  },
)

it.each(['editor', 'document'] as const)(
  'Docs Svelte References closes stale dialogs after editor or document replacement: %s',
  async (change) => {
    const view = ui()
    await view.click('ribbonCitation')
    await view.click('ribbonAddNewSource')
    const title = view.field('ribbonSourceTitle')
    await value(title, 'Old document source')
    if (change === 'editor') view.props.editor = makeEditor()
    else view.props.documentKey = {}
    await tick()
    expect(view.dialog()).toBeNull()
    key(title, 'Enter')
    expect(view.props.onAddSource).not.toHaveBeenCalled()
  },
)

it('Docs Svelte References preserves dialog drafts focus and selections across all languages', async () => {
  const view = ui()
  await view.click('ribbonCaption')
  await value(view.field('ribbonCaptionLabel'), 'ribbonCaptionEquation')
  const caption = view.field('ribbonCaption') as HTMLInputElement
  await value(caption, 'Equation draft')
  caption.focus()
  caption.setSelectionRange(2, 5)
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(caption)
    expect(caption.value).toBe('Equation draft')
    expect(caption.selectionStart).toBe(2)
    expect(view.field('ribbonCaptionLabel').value).toBe('ribbonCaptionEquation')
  }
  await view.click('ribbonCancel')
  await view.click('ribbonCitation')
  await view.click('ribbonAddNewSource')
  await value(view.field('ribbonSourceType'), 'JournalArticle')
  const title = view.field('ribbonSourceTitle') as HTMLInputElement
  await value(title, 'Source draft')
  title.focus()
  title.setSelectionRange(1, 4)
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(title)
    expect(title.value).toBe('Source draft')
    expect(title.selectionStart).toBe(1)
    expect(view.field('ribbonSourceType').value).toBe('JournalArticle')
    expect(view.field('ribbonSourceJournalName')).toBeDefined()
  }
})

it('Docs Svelte References traps focus cancels dialogs and ignores composition Enter', async () => {
  const view = ui()
  const opener = view.button('ribbonCaption')
  opener.focus()
  await view.click('ribbonCaption')
  const input = view.field('ribbonCaption')
  await value(input, 'Uncommitted')
  key(input, 'Enter', { isComposing: true })
  expect(view.dialog()).not.toBeNull()
  const last = view.button('ribbonInsert', view.dialog())
  last.focus()
  key(last, 'Tab')
  expect(document.activeElement).toBe(view.field('ribbonCaptionLabel'))
  key(view.field('ribbonCaptionLabel'), 'Escape')
  await tick()
  expect(view.dialog()).toBeNull()
  expect(document.activeElement).toBe(opener)
  expect(generated(view.props.editor)).toHaveLength(0)
})

it('Docs Svelte References preserves Zotero visibility commands and note-field safeguards', async () => {
  const view = ui()
  expect(view.button('zoteroCitation')).toBeUndefined()
  expect(view.target.querySelector('.gladoffice-ai')).toBeNull()
  view.props.zoteroAvailable = true
  await tick()
  await view.click('zoteroCitation')
  await view.click('zoteroBibliography')
  await view.click('zoteroRefresh')
  await view.click('zoteroDocumentSettings')
  await view.click('zoteroDocumentPreferences')
  await view.click('zoteroDocumentSettings')
  await view.click('zoteroRemoveCodes')
  expect(vi.mocked(view.props.onZoteroCommand!).mock.calls.map(([command]) => command)).toEqual([
    'addEditCitation',
    'addEditBibliography',
    'refresh',
    'setDocPrefs',
    'removeCodes',
  ])
  view.props.zoteroNoteFields = true
  await tick()
  await view.click('zoteroCitation')
  expect(view.props.onAlert).toHaveBeenLastCalledWith(
    translate('en', 'zoteroNoteFieldsUnsupported'),
  )
  expect(view.props.onZoteroCommand).toHaveBeenCalledTimes(5)
})

it('Docs Svelte References fences late Zotero feedback and permits retry after failure', async () => {
  const view = ui({ zoteroAvailable: true })
  const wait = deferred<{ ok: false; error: string; errorCode: 'connection-refused' }>()
  vi.mocked(view.props.onZoteroCommand!).mockReturnValueOnce(wait.promise)
  await view.click('zoteroCitation')
  await view.click('zoteroCitation')
  expect(view.props.onZoteroCommand).toHaveBeenCalledOnce()
  wait.resolve({ ok: false, error: 'offline', errorCode: 'connection-refused' })
  await tick()
  await tick()
  expect(view.props.onAlert).toHaveBeenLastCalledWith(translate('en', 'zoteroConnectionError'))
  vi.mocked(view.props.onZoteroCommand!).mockRejectedValueOnce(new Error('host exception'))
  await view.click('zoteroRefresh')
  await tick()
  expect(view.props.onAlert).toHaveBeenLastCalledWith(translate('en', 'zoteroOperationError'))
  const late = deferred<{ ok: boolean }>()
  vi.mocked(view.props.onZoteroCommand!).mockReturnValueOnce(late.promise)
  await view.click('zoteroCitation')
  const count = vi.mocked(view.props.onAlert!).mock.calls.length
  view.props.documentKey = {}
  await tick()
  late.reject(new Error('stale failure'))
  await tick()
  await tick()
  expect(view.props.onAlert).toHaveBeenCalledTimes(count)
  await view.click('zoteroRefresh')
  expect(view.button('zoteroRefresh').disabled).toBe(false)
})

it('Docs Svelte References preserves an index draft and open menu focus across all languages', async () => {
  const view = ui({
    sources: [{ tag: 'source', type: 'Book', author: 'Author', title: 'Source', year: '2026' }],
  })
  await view.click('ribbonCitation')
  const citation = view.target.querySelector<HTMLButtonElement>('[data-source-tag="source"]')!
  citation.focus()
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(citation)
  }
  key(citation, 'Escape')
  expect(document.activeElement).toBe(view.button('ribbonCitation'))
  await view.click('ribbonIndex')
  await view.click('ribbonMarkEntry')
  const input = view.field('ribbonMarkEntryPh') as HTMLInputElement
  await value(input, 'Index draft')
  input.focus()
  input.setSelectionRange(1, 4)
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(input.value).toBe('Index draft')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(1)
  }
})

it('Docs Svelte References uses current source tags and clamps a captured index position', async () => {
  const view = ui({ editor: makeEditor([paragraph('A long selected text')]) })
  await view.click('ribbonCitation')
  await view.click('ribbonAddNewSource')
  await value(view.field('ribbonSourceTitle'), 'New source')
  view.props.sources = [
    { tag: 'Newsourc', type: 'Book', author: '', title: 'Other source', year: '' },
  ]
  await view.click('ribbonAdd')
  expect(view.props.sources.at(-1)?.tag).toBe('Newsourc_2')
  await view.click('ribbonIndex')
  await view.click('ribbonMarkEntry')
  await value(view.field('ribbonMarkEntryPh'), 'Shortened document')
  view.props.editor.commands.setContent({ type: 'doc', content: [paragraph('Short')] })
  await view.click('appOk')
  const terms: string[] = []
  view.props.editor.state.doc.descendants((node) => {
    if (node.type.name === 'docXeMark') terms.push(node.attrs.term)
  })
  expect(terms).toEqual(['Shortened document'])
})

it.each(['dispose', 'permission', 'visibility'] as const)(
  'Docs Svelte References ignores stale Zotero errors after %s',
  async (change) => {
    const view = ui({ zoteroAvailable: true })
    const wait = deferred<{ ok: boolean }>()
    vi.mocked(view.props.onZoteroCommand!).mockReturnValueOnce(wait.promise)
    await view.click('zoteroCitation')
    if (change === 'dispose') await view.dispose()
    if (change === 'permission') view.props.canEdit = false
    if (change === 'visibility') view.props.zoteroAvailable = false
    await tick()
    wait.reject(new Error('late failure'))
    await tick()
    await tick()
    expect(view.props.onAlert).not.toHaveBeenCalled()
  },
)

it('Docs Svelte References rejects commands after its editor is destroyed', async () => {
  const view = ui()
  view.props.editor.destroy()
  await tick()
  expect(view.button('ribbonFootnote').disabled).toBe(true)
  view.button('ribbonFootnote').dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(view.props.onInsertNote).not.toHaveBeenCalled()
})

it('Docs References caption numbering treats sequence labels literally', () => {
  const editor = makeEditor([
    { type: 'docProtected', attrs: { genXml: generateCaptionXml('Fig. (A)', 1, 'Existing') } },
    paragraph(),
  ])
  expect(nextCaptionNumber(editor, [], 'Fig. (A)')).toBe(2)
  expect(nextCaptionNumber(editor, [], 'Fig')).toBe(1)
})

it('Docs Svelte References rejects main-body operations while a subeditor is active', async () => {
  const view = ui()
  const subeditor = makeEditor([paragraph('Textbox or header content')])
  const mainBefore = view.props.editor.getJSON()
  const subBefore = subeditor.getJSON()
  await view.click('ribbonCaption')
  await value(view.field('ribbonCaption'), 'Wrong editor')
  view.props.activeEditor = subeditor
  await tick()
  expect(view.button('ribbonFootnote').disabled).toBe(true)
  expect(view.button('ribbonToc').disabled).toBe(true)
  view.button('ribbonFootnote').dispatchEvent(new MouseEvent('click', { bubbles: true }))
  key(view.field('ribbonCaption'), 'Enter')
  expect(view.props.onInsertNote).not.toHaveBeenCalled()
  expect(view.props.editor.getJSON()).toEqual(mainBefore)
  expect(subeditor.getJSON()).toEqual(subBefore)
  view.props.activeEditor = view.props.editor
  await tick()
  expect(view.button('ribbonFootnote').disabled).toBe(false)
  await view.click('ribbonInsert')
  expect(generated(view.props.editor).at(-1)?.attrs?.fieldDisplay.left).toBe(
    'Figure 1 Wrong editor',
  )
})

it('Docs Svelte References preserves each dialog across same-document prop updates', async () => {
  const documentKey = { file: 'same-document' }
  for (const kind of ['caption', 'source', 'index'] as const) {
    const view = ui({ documentKey })
    if (kind === 'caption') await view.click('ribbonCaption')
    if (kind === 'source') {
      await view.click('ribbonCitation')
      await view.click('ribbonAddNewSource')
    }
    if (kind === 'index') {
      await view.click('ribbonIndex')
      await view.click('ribbonMarkEntry')
    }
    const input = view.dialog().querySelector<HTMLInputElement>('input')!
    input.focus()
    await value(input, 'Persistent draft')
    Object.assign(view.props, { documentKey, blocks: [...view.props.blocks] })
    await tick()
    expect(view.dialog()).not.toBeNull()
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('Persistent draft')
    expect(input.disabled).toBe(false)
    await view.dispose()
  }
})
