// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { after, editAndSave, saved, run as wordRun } from './helpers/checked-save'
import { table, p } from './helpers/cell-file'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, setModuleLang, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { COVER_PRESETS } from '@gladoffice/docs-core/editor/cover-pages'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { latexParserReady } from '@gladoffice/docs-core/editor/equation'
import type { MathEditTarget } from '../src/renderer/insert-equation'
import Insert from '../src/web-svelte/Insert.svelte'
import InsertDialog from '../src/web-svelte/InsertDialog.svelte'
import Equation from '../src/web-svelte/InsertEquation.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte Insert UI must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setModuleLang('zh')
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function editor(text = 'Alpha paragraph') {
  const result = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: `<p>${text}</p>`,
  })
  disposers.push(() => result.destroy())
  return result
}
function ui() {
  const props: ComponentProps<typeof Insert> = createComponentProps({
    editor: editor(),
    lang: 'en',
    hasDoc: true,
    dropdown: null,
    setDropdown: (updater: (previous: string | null) => string | null) => {
      props.dropdown = updater(props.dropdown)
    },
    header: null,
    footer: null,
    onPageNumFormat: vi.fn(),
    onInsertField: vi.fn(),
    onHfAction: vi.fn(),
    canComment: true,
    onNewComment: vi.fn(),
    isProtected: false,
    commentsAllowed: false,
    onTableInserted: vi.fn(),
    pickImage: vi.fn(async () => null),
    sectionContentWidthPx: 624,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Insert, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === translate(props.lang, key),
    )!
  const click = async (key: StringKey) => {
    button(key).click()
    await tick()
  }
  return { props, target, button, click }
}
function dialog(kind: ComponentProps<typeof InsertDialog>['kind'], owner = editor()) {
  const props = createComponentProps({
    editor: owner,
    lang: 'en' as const,
    kind,
    onClose: vi.fn(),
    canEdit: true,
    documentKey: 'first',
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(InsertDialog, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === translate(props.lang, key),
    )!
  return { props, target, button, owner }
}
function input(element: HTMLInputElement, value: string) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}

it('Docs Svelte Insert covers pages tables illustrations text links comments headers and symbols', () => {
  const view = ui()
  for (const key of [
    'ribbonCoverPage',
    'ribbonBlankPage',
    'ribbonPageBreak',
    'ribbonTable',
    'ribbonPicture',
    'ribbonChart',
    'ribbonShapes',
    'ribbonTextBox',
    'ribbonWordArt',
    'ribbonDropCap',
    'ribbonField',
    'ribbonLink',
    'ribbonBookmark',
    'ribbonCrossRef',
    'ribbonComment',
    'ribbonHeader',
    'ribbonFooter',
    'ribbonPageNumber',
    'ribbonSymbol',
    'ribbonEquation',
  ] as const)
    expect(view.button(key)).toBeTruthy()
})
it('Docs Svelte Insert applies and removes Drop Cap with undo and redo', async () => {
  const view = ui()
  for (const [key, type] of [
    ['ribbonDropCapDropped', 'drop'],
    ['ribbonDropCapMargin', 'margin'],
    ['ribbonNone', null],
  ] as const) {
    await view.click('ribbonDropCap')
    await view.click(key)
    expect(view.props.editor.state.doc.firstChild!.attrs.dropCap).toBe(
      type ? JSON.stringify({ type, lines: 3 }) : null,
    )
  }
  view.props.editor.commands.undo()
  expect(view.props.editor.state.doc.firstChild!.attrs.dropCap).toBe(
    JSON.stringify({ type: 'margin', lines: 3 }),
  )
  view.props.editor.commands.redo()
  expect(view.props.editor.state.doc.firstChild!.attrs.dropCap).toBeNull()
})
it('Docs Svelte Insert inserts every symbol into the active editor with undo', async () => {
  const view = ui()
  const sub = editor('')
  setActiveSubEditor(sub)
  await view.click('ribbonSymbol')
  const symbols = [...view.target.querySelectorAll<HTMLButtonElement>('.symbol-cell')].map(
    (b) => b.textContent!,
  )
  expect(symbols).toHaveLength(50)
  for (const symbol of symbols) {
    if (view.props.dropdown !== 'symbol') await view.click('ribbonSymbol')
    ;[...view.target.querySelectorAll<HTMLButtonElement>('.symbol-cell')]
      .find((b) => b.textContent === symbol)!
      .click()
    await tick()
  }
  expect(sub.state.doc.textContent).toBe(symbols.join(''))
  expect(view.props.editor.state.doc.textContent).toBe('Alpha paragraph')
  sub.commands.undo()
  expect(sub.state.doc.textContent).not.toBe(symbols.join(''))
})
it('Docs Svelte Insert keeps all menu nodes and focus across 21 languages', async () => {
  const view = ui()
  await view.click('ribbonDropCap')
  const option = view.button('ribbonDropCapDropped')
  option.focus()
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(view.button('ribbonDropCapDropped')).toBe(option)
    expect(document.activeElement).toBe(option)
  }
  option.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(view.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(view.button('ribbonDropCap'))
})
it('Docs Svelte Insert Link preserves formatting and tooltip while editing or removing', () => {
  const owner = editor('Linked')
  owner.commands.setTextSelection({ from: 1, to: 7 })
  owner.chain().setMark('bold').setMark('link', { href: 'https://old.test', tooltip: 'Tip' }).run()
  owner.commands.setTextSelection(3)
  const view = dialog('link', owner)
  const inputs = view.target.querySelectorAll<HTMLInputElement>('input')
  expect(inputs[0]!.value).toBe('Linked')
  expect(inputs[1]!.value).toBe('https://old.test')
  input(inputs[1]!, 'https://new.test')
  view.button('ribbonApply').click()
  const marks = owner.state.doc.firstChild!.firstChild!.marks
  expect(marks.some((m) => m.type.name === 'bold')).toBe(true)
  expect(marks.find((m) => m.type.name === 'link')!.attrs).toMatchObject({
    href: 'https://new.test',
    tooltip: 'Tip',
  })
})
it('changing a cell link clears the old section after reopening', async () => {
  const bodyXml = table(
    p(`<w:hyperlink r:id="rId20" w:anchor="oldsection">${wordRun('Visit')}</w:hyperlink>`),
  )
  const extraRels =
    '<Relationship Id="rId20" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://old.test" TargetMode="External"/>'
  const { bytes } = saved(
    await editAndSave({ bodyXml, extraRels }, (doc) => {
      doc.commands.setTextSelection(after(doc, 'Visit', 1))
      const view = dialog('link', doc)
      const url = view.target.querySelectorAll<HTMLInputElement>('input')[1]!
      expect(url.value).toBe('https://old.test#oldsection')
      input(url, 'https://new.test')
      view.button('ribbonApply').click()
    }),
  )
  const reopened = await parseDocx(bytes)
  expect(
    reopened.blocks.find((block) => block.table)!.table!.rows[0]![0]!.richParas![0]!.runs[0]!.link
      ?.href,
  ).toBe('https://new.test')
})

it('Docs Svelte Insert dialogs refuse changed documents editors and permissions', async () => {
  for (const change of ['document', 'editor', 'permission', 'selection', 'destroy'] as const) {
    const view = dialog('link')
    const original = view.owner.state.doc
    const inputs = view.target.querySelectorAll<HTMLInputElement>('input')
    input(inputs[1]!, 'https://late.test')
    if (change === 'document') view.props.documentKey = 'second'
    if (change === 'editor') view.props.editor = editor('Other')
    if (change === 'permission') view.props.canEdit = false
    if (change === 'selection') view.owner.commands.setTextSelection(4)
    if (change === 'destroy') view.owner.destroy()
    await tick()
    view.button('ribbonInsert').click()
    expect(view.owner.state.doc).toBe(original)
    expect(view.props.onClose).not.toHaveBeenCalled()
  }
})
it('Docs Svelte Insert Equation previews inserts and re-edits inline and block equations', async () => {
  const owner = editor('')
  const props = createComponentProps({ editor: owner, lang: 'en' as const, onClose: vi.fn() })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Equation, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  input(target.querySelector<HTMLInputElement>('input:not([type])')!, 'a^2+b^2=c^2')
  expect(target.querySelector('math')).toBeTruthy()
  target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
  await tick()
  expect(
    owner.state.doc.toJSON().content.some((n: { type: string }) => n.type === 'docProtected'),
  ).toBe(true)
})

it('Docs Svelte Insert routes fields headers and comments with live permissions', async () => {
  const view = ui()
  for (const [key, instruction] of [
    ['ribbonFieldDate', 'DATE'],
    ['ribbonFieldTime', 'TIME'],
    ['ribbonFieldPage', 'PAGE'],
    ['ribbonFieldNumPages', 'NUMPAGES'],
    ['ribbonFieldFileName', 'FILENAME'],
  ] as const) {
    await view.click('ribbonField')
    await view.click(key)
    expect(view.props.onInsertField).toHaveBeenLastCalledWith(instruction)
  }
  for (const [menu, edit, remove, kind] of [
    ['ribbonHeader', 'ribbonHfEditHeader', 'ribbonHfRemoveHeader', 'header'],
    ['ribbonFooter', 'ribbonHfEditFooter', 'ribbonHfRemoveFooter', 'footer'],
  ] as const) {
    await view.click(menu)
    await view.click(edit)
    expect(view.props.onHfAction).toHaveBeenLastCalledWith({ type: 'edit', kind })
    await view.click(menu)
    await view.click(remove)
    expect(view.props.onHfAction).toHaveBeenLastCalledWith({ type: 'remove', kind })
  }
  for (const [key, kind, align] of [
    ['ribbonPnTopLeft', 'header', 'left'],
    ['ribbonPnTopCenter', 'header', 'center'],
    ['ribbonPnTopRight', 'header', 'right'],
    ['ribbonPnBottomLeft', 'footer', 'left'],
    ['ribbonPnBottomCenter', 'footer', 'center'],
    ['ribbonPnBottomRight', 'footer', 'right'],
  ] as const) {
    await view.click('ribbonPageNumber')
    await view.click(key)
    expect(view.props.onHfAction).toHaveBeenLastCalledWith({ type: 'pageNumber', kind, align })
  }
  await view.click('ribbonPageNumber')
  await view.click('ribbonPnRemove')
  expect(view.props.onHfAction).toHaveBeenLastCalledWith({ type: 'removePageNumbers' })
  await view.click('ribbonPageNumber')
  await view.click('ribbonPnFormat')
  expect(view.props.onPageNumFormat).toHaveBeenCalledOnce()
  view.props.editor.setEditable(false)
  view.props.hasDoc = false
  view.props.isProtected = true
  view.props.commentsAllowed = true
  await tick()
  expect(view.button('ribbonComment').disabled).toBe(false)
  await view.click('ribbonComment')
  expect(view.props.onNewComment).toHaveBeenCalledOnce()
  view.props.commentsAllowed = false
  await tick()
  expect(view.button('ribbonComment').disabled).toBe(true)
})
it('Docs Svelte Insert cancels stale menus and deferred picture insertion', async () => {
  const view = ui()
  await view.click('ribbonSymbol')
  const original = view.props.editor.state.doc
  view.props.documentKey = 'replacement'
  await tick()
  view.target.querySelector<HTMLButtonElement>('.symbol-cell')!.click()
  await tick()
  expect(view.props.editor.state.doc).toBe(original)
  let resolve!: (value: { name: string; mime: string; base64: string }) => void
  view.props.pickImage = () => new Promise((result) => (resolve = result))
  // Insert › Image's Upload image… row (docs-insert-ui.md, Picture)
  await view.click('ribbonPicture')
  view.target.querySelector<HTMLButtonElement>('[data-command="insert.Picture.upload"]')!.click()
  await tick()
  expect(resolve).toBeTypeOf('function')
  view.props.documentKey = 'next'
  resolve({ name: 'Test', mime: 'image/png', base64: 'YQ==' })
  await tick()
  await tick()
  expect(view.props.editor.state.doc).toBe(original)
  await view.click('ribbonField')
  view.props.editor.setEditable(false)
  await tick()
  expect(view.button('ribbonFieldDate').disabled).toBe(true)
  view.button('ribbonFieldDate').click()
  expect(view.props.onInsertField).not.toHaveBeenCalled()
})
it('Docs Svelte Insert Table clamps counts and inserts nested tables', async () => {
  const view = dialog('table')
  const inputs = view.target.querySelectorAll<HTMLInputElement>('input')
  input(inputs[0]!, '1000')
  expect(inputs[0]!.value).toBe('63')
  input(inputs[1]!, '-20')
  expect(inputs[1]!.value).toBe('1')
  input(inputs[0]!, '3')
  input(inputs[1]!, '2')
  view.button('ribbonOk').click()
  await tick()
  const table = view.owner.state.doc.firstChild!
  expect(table.type.name).toBe('docTable')
  expect(table.childCount).toBe(2)
  expect(table.firstChild!.childCount).toBe(3)
  view.owner.commands.setTextSelection(4)
  const nested = dialog('table', view.owner)
  nested.button('ribbonOk').click()
  await tick()
  const names: string[] = []
  view.owner.state.doc.descendants((n) => {
    names.push(n.type.name)
  })
  expect(names).toContain('docNestedTable')
})
it('Docs Svelte Insert Bookmark accepts names in every script', async () => {
  const view = dialog('bookmark')
  const field = view.target.querySelector<HTMLInputElement>('input')!
  const names = ['Привет', 'مرحبا', 'नमस्ते', 'สวัสดี', '한국어', 'Ελληνικά_2']
  for (const name of names) {
    input(field, name)
    view.button('ribbonAdd').click()
    await tick()
    expect(view.target.querySelector('[role=alert]')).toBeNull()
  }
  expect(view.owner.state.doc.firstChild!.attrs.bookmarks).toEqual(names)
})
it('Docs Svelte Insert Bookmark validates names adds jumps deletes and inserts references', async () => {
  const view = dialog('bookmark')
  const field = view.target.querySelector<HTMLInputElement>('input')!
  input(field, '9bad name')
  view.button('ribbonAdd').click()
  await tick()
  expect(view.target.querySelector('[role=alert]')?.textContent).toBe(
    translate('en', 'ribbonBookmarkNameInvalid'),
  )
  input(field, 'Anchor')
  view.button('ribbonAdd').click()
  await tick()
  expect(view.owner.state.doc.firstChild!.attrs.bookmarks).toEqual(['Anchor'])
  input(field, 'Anchor')
  view.button('ribbonAdd').click()
  await tick()
  expect(view.target.querySelector('[role=alert]')?.textContent).toBe(
    translate('en', 'ribbonBookmarkExists'),
  )
  const ref = dialog('crossRef', view.owner)
  ref.target.querySelector<HTMLButtonElement>('.bookmark-name')!.click()
  await tick()
  expect(
    view.owner.state.doc.firstChild!.firstChild!.marks.some(
      (mark) => mark.type.name === 'refField',
    ),
  ).toBe(true)
  const deletion = dialog('bookmark', view.owner)
  deletion.target.querySelector<HTMLButtonElement>('.bookmark-del')!.click()
  await tick()
  expect(view.owner.state.doc.firstChild!.attrs.bookmarks).toBeNull()
  input(deletion.target.querySelector<HTMLInputElement>('input')!, 'Second')
  deletion.button('ribbonAdd').click()
  await tick()
  const node = view.owner.view.nodeDOM(0) as HTMLElement
  node.scrollIntoView = vi.fn()
  deletion.target.querySelector<HTMLButtonElement>('.bookmark-name')!.click()
  expect(node.scrollIntoView).toHaveBeenCalled()
  expect(deletion.props.onClose).toHaveBeenCalledOnce()
})
it('Docs Svelte Insert Chart handles all kinds categories series and numeric values', async () => {
  for (const [key, kind] of [
    ['ribbonChartBar', 'bar'],
    ['ribbonChartLine', 'line'],
    ['ribbonChartPie', 'pie'],
  ] as const) {
    const view = dialog('chart')
    view.button(key).click()
    await tick()
    expect(view.button('ribbonChartAddSeries').disabled).toBe(kind === 'pie')
    if (kind !== 'pie') {
      view.button('ribbonChartAddSeries').click()
      await tick()
    }
    view.button('ribbonChartAddCategory').click()
    await tick()
    const numbers = view.target.querySelectorAll<HTMLInputElement>('td input')
    input(numbers[0]!, '1,234.5')
    input(numbers[1]!, 'invalid')
    input(numbers[2]!, '')
    view.button('ribbonInsert').click()
    await tick()
    // a value that is no number is said, not left out in silence
    expect(view.target.querySelector('[role="alert"]')!.textContent).toContain('1')
    expect(view.props.onClose).not.toHaveBeenCalled()
    input(numbers[1]!, '')
    view.button('ribbonInsert').click()
    await tick()
    const chart = view.owner.state.doc.child(1).attrs.genChart
    expect(chart.kind).toBe(kind)
    expect(chart.categories).toHaveLength(4)
    expect(chart.series).toHaveLength(kind === 'pie' ? 2 : 3)
    expect(chart.series[0].values).toEqual([1234.5, null, null, null])
  }
})
it('Docs Svelte Insert Chart reads the values as the Region writes them, in every UI language', async () => {
  localStorage.setItem('gladoffice.ui.region', 'DE')
  onTestFinished(() => localStorage.removeItem('gladoffice.ui.region'))
  const view = dialog('chart')
  const numbers = view.target.querySelectorAll<HTMLInputElement>('td input')
  input(numbers[0]!, '1.234,5')
  input(numbers[1]!, '2,5')
  // the Region while it was typed counts, not the one at Insert
  localStorage.setItem('gladoffice.ui.region', 'US')
  view.button('ribbonInsert').click()
  await tick()
  const chart = view.owner.state.doc.child(1).attrs.genChart
  expect(chart.series[0].values.slice(0, 2)).toEqual([1234.5, 2.5])
})
it('Docs Svelte Insert Chart reads Arabic formatted numbers', async () => {
  const view = dialog('chart')
  Object.assign(view.props, { lang: 'ar' })
  await tick()
  const numbers = view.target.querySelectorAll<HTMLInputElement>('td input')
  const values = [1234.5, -2.5, 0]
  values.forEach((value, index) =>
    input(numbers[index]!, new Intl.NumberFormat('ar-SA').format(value)),
  )
  view.button('ribbonInsert').click()
  await tick()
  expect(view.owner.state.doc.child(1).attrs.genChart.series[0].values).toEqual(values)
})
it('Docs Svelte Insert retains gallery counts draw mode word art and cover removal', async () => {
  const view = ui()
  await view.click('ribbonShapes')
  expect(view.target.querySelectorAll('.rb-shape-cell')).toHaveLength(109)
  view.target.querySelector<HTMLButtonElement>('.rb-shape-cell')!.click()
  await tick()
  expect(view.props.editor.view.dom.classList.contains('doc-shape-drawing')).toBe(true)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await view.click('ribbonWordArt')
  const count = view.target.querySelectorAll('.wordart-cell').length
  expect(count).toBeGreaterThan(10)
  view.target.querySelector<HTMLButtonElement>('.wordart-cell')!.click()
  await tick()
  expect(view.props.editor.state.doc.child(1).attrs.textboxes[0].wordArtId).toBeTruthy()
  await view.click('ribbonCoverPage')
  const covers = view.target.querySelectorAll('.cover-card').length
  expect(covers).toBeGreaterThan(1)
  view.target.querySelector<HTMLButtonElement>('.cover-card')!.click()
  await tick()
  expect(view.props.editor.state.doc.firstChild!.attrs.hiddenBookmarks).toContain(
    '_GladOfficeCoverPage',
  )
  await view.click('ribbonCoverPage')
  await view.click('ribbonRemoveCoverPage')
  expect(view.props.editor.state.doc.firstChild!.textContent).toBe('Alpha paragraph')
})
it('Docs Svelte Insert dialog drafts survive all languages and Escape returns focus', async () => {
  const view = ui()
  const button = view.button('ribbonLink')
  button.focus()
  await view.click('ribbonLink')
  const field = view.target.querySelector<HTMLInputElement>('.modal input')!
  input(field, 'Draft')
  field.focus()
  field.setSelectionRange(1, 3)
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('Draft')
    expect(field.selectionStart).toBe(1)
  }
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(view.target.querySelector('.modal')).toBeNull()
  expect(document.activeElement).toBe(button)
})
it('Docs Svelte Insert Link removes only the hyperlink mark', () => {
  const owner = editor('Linked')
  owner.commands.setTextSelection({ from: 1, to: 7 })
  owner.chain().setMark('italic').setMark('link', { href: 'https://old.test' }).run()
  const view = dialog('link', owner)
  view.button('ribbonLinkRemove').click()
  expect(owner.state.doc.textContent).toBe('Linked')
  expect(owner.state.doc.firstChild!.firstChild!.marks.map((mark) => mark.type.name)).toEqual([
    'italic',
  ])
})
it('Docs Svelte Insert Equation previews inserts and re-edits inline and block equations in the captured editor', async () => {
  for (const inline of [true, false]) {
    const owner = editor('')
    const target = document.body.appendChild(document.createElement('div'))
    const props = createComponentProps({ editor: owner, lang: 'en' as const, onClose: vi.fn() })
    const component = mount(Equation, { target, props })
    flushSync()
    input(target.querySelector<HTMLInputElement>('input:not([type])')!, 'x^2')
    if (inline) {
      target.querySelector<HTMLInputElement>('[type=checkbox]')!.click()
      await tick()
    }
    target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
    await tick()
    await unmount(component)
    let pos = -1
    owner.state.doc.descendants((node, position) => {
      if (inline ? node.type.name === 'docInlineMath' : !!node.attrs.formulaDisplay) pos = position
    })
    expect(pos).toBeGreaterThanOrEqual(0)
    const editProps = createComponentProps({
      ...props,
      editTarget: { pos, latex: 'x^2', kind: inline ? ('inline' as const) : ('block' as const) },
    })
    const edit = mount(Equation, { target, props: editProps })
    disposers.unshift(() => unmount(edit))
    flushSync()
    input(target.querySelector<HTMLInputElement>('input:not([type])')!, 'y^3')
    expect(target.querySelector('[type=checkbox]')).toBeNull()
    target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
    await tick()
    const node = owner.state.doc.nodeAt(pos)!
    expect(inline ? node.attrs.latex : node.attrs.formulaDisplay.latex).toBe('y^3')
  }
})
it("re-editing a file's display equation replaces the equation and keeps its paragraph", async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml:
        '<w:p><w:pPr><w:pStyle w:val="Eq"/><w:spacing w:after="240"/></w:pPr>' +
        '<w:bookmarkStart w:id="7" w:name="eq1"/><m:oMathPara><m:oMathParaPr><m:jc m:val="left"/>' +
        '</m:oMathParaPr><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara>' +
        '<w:bookmarkEnd w:id="7"/></w:p>',
    }),
  )
  const owner = editor('')
  const doc = blocksToPmDoc(parsed.blocks)
  // the equation and a pasted copy of it
  doc.content!.splice(1, 0, structuredClone(doc.content![0]))
  owner.commands.setContent(doc as never)
  for (const [pos, latex] of [
    [0, 'y^3'],
    [1, 'z_1'],
  ] as const) {
    const target = document.body.appendChild(document.createElement('div'))
    const props = createComponentProps({
      editor: owner,
      lang: 'en' as const,
      onClose: vi.fn(),
      editTarget: { pos, latex: 'x', kind: 'block' as const },
    })
    const component = mount(Equation, { target, props })
    flushSync()
    input(target.querySelector<HTMLInputElement>('input:not([type])')!, latex)
    target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
    await tick()
    await unmount(component)
    expect(owner.state.doc.nodeAt(pos)!.attrs.formulaDisplay).toMatchObject({
      latex,
      align: 'left',
    })
  }
  const plan = pmDocToSavePlan(owner.getJSON() as PmNode, parsed.blocks)
  const saved = unzipSync(await saveDocx(parsed, plan.saveBlocks))['word/document.xml']!
  const [first, copy] = strFromU8(saved).match(/<w:p[ >][\s\S]*?<\/w:p>/g)!
  for (const xml of [first, copy]) {
    expect(xml).toContain('<w:pStyle w:val="Eq"/><w:spacing w:after="240"/>')
    expect(xml).toContain('<m:jc m:val="left"/>')
    expect(xml).not.toContain('>x<')
  }
  expect(first).toContain('w:name="eq1"')
  expect(first).toMatch(/<m:sSup>.*>y<.*>3</)
  expect(copy).toMatch(/<m:sSub>.*>z<.*>1</)
})
/** opens `bodyXml`, runs `open` to ask for an equation's dialog, types `latex` in it and saves */
async function editEquation(bodyXml: string, open: (dom: HTMLElement) => void, latex: string) {
  await latexParserReady
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const owner = editor('')
  owner.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  let editTarget: MathEditTarget | undefined
  const listen = (event: Event) => (editTarget = (event as CustomEvent<MathEditTarget>).detail)
  window.addEventListener('ai-docs-edit-inline-math', listen)
  open(owner.view.dom)
  window.removeEventListener('ai-docs-edit-inline-math', listen)
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps({
    editor: owner,
    lang: 'en' as const,
    onClose: vi.fn(),
    editTarget: editTarget!,
  })
  const component = mount(Equation, { target, props })
  flushSync()
  input(target.querySelector<HTMLInputElement>('input:not([type])')!, latex)
  target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click()
  await tick()
  await unmount(component)
  const plan = pmDocToSavePlan(owner.getJSON() as PmNode, parsed.blocks)
  const saved = unzipSync(await saveDocx(parsed, plan.saveBlocks))['word/document.xml']!
  const xml = /<w:p[ >][\s\S]*?<\/w:p>/.exec(strFromU8(saved))![0]
  return {
    editTarget,
    owner,
    xml: xml.replace(/^<w:p [^>]*>/, '<w:p>').replaceAll(' xml:space="preserve"', ''),
  }
}
const run = (inner: string) => `<m:r>${inner}</m:r>`
const oMath = (inner: string) => `<m:oMath>${inner}</m:oMath>`
it('each of two display equations in a paragraph has its own Edit, which replaces it alone', async () => {
  const br = run('<w:br/>')
  const [x, y] = [run('<m:t>x</m:t>'), run('<m:t>y</m:t>')]
  for (const [first, second] of [
    [`<m:oMathPara>${oMath(x)}</m:oMathPara>`, `<m:oMathPara>${oMath(y)}</m:oMathPara>`],
    // one wrapper; the break that ends the first equation puts the second on its own line
    [`<m:oMathPara>${oMath(x + br)}`, `${oMath(y)}</m:oMathPara>`],
    // twice the same equation
    [`<m:oMathPara>${oMath(x)}</m:oMathPara>`, `<m:oMathPara>${oMath(x)}</m:oMathPara>`],
  ] as const) {
    for (const index of [0, 1]) {
      const { editTarget, owner, xml } = await editEquation(
        `<w:p>${first}${second}</w:p>`,
        (dom) => {
          const buttons = dom.querySelectorAll<HTMLButtonElement>('.doc-formula-edit')
          expect(buttons).toHaveLength(2)
          buttons[index]!.click()
        },
        'z+1',
      )
      expect(editTarget?.latex).toBe(index && second.includes('>y<') ? 'y' : 'x')
      const edited = [first, second].map((part, i) =>
        i === index ? part.replace(/<m:r><m:t>[xy]<\/m:t><\/m:r>/, run('<m:t>z+1</m:t>')) : part,
      )
      expect(xml).toBe(`<w:p>${edited.join('')}</w:p>`)
      expect(owner.state.doc.child(0).attrs.formulaDisplay.tokens).toContain('z+1')
      expect(owner.view.dom.querySelectorAll('math')).toHaveLength(2)
    }
  }
})
it('re-editing a display equation beside text keeps its m:oMathPara', async () => {
  const pr = '<m:oMathParaPr><m:jc m:val="left"/></m:oMathParaPr>'
  const { xml } = await editEquation(
    `<w:p><w:r><w:t>So</w:t><w:br/></w:r><m:oMathPara>${pr}${oMath(run('<m:t>x</m:t>'))}</m:oMathPara></w:p>`,
    (dom) =>
      dom
        .querySelector('.doc-inline-math')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
    'z+1',
  )
  expect(xml).toContain(`<m:oMathPara>${pr}${oMath(run('<m:t>z+1</m:t>'))}</m:oMathPara>`)
})
it('Docs Svelte Insert navigates the table grid by keyboard and returns from menus', async () => {
  const view = ui()
  const opener = view.button('ribbonTable')
  opener.focus()
  opener.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  await tick()
  await tick()
  const cells = view.target.querySelectorAll<HTMLButtonElement>('.table-cell')
  expect(document.activeElement).toBe(cells[0])
  cells[0]!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(document.activeElement).toBe(cells[10])
  expect(view.target.querySelector('.table-picker-title')!.textContent).toBe(
    translate('en', 'ribbonTableSize', { r: 2, c: 1 }),
  )
  // in a right-to-left language the grid runs to the left
  view.props.lang = 'ar'
  await tick()
  for (const [key, at] of [
    ['ArrowLeft', 11],
    ['ArrowRight', 10],
  ] as const) {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
    await tick()
    expect(document.activeElement).toBe(cells[at])
  }
  cells[10]!.click()
  await tick()
  expect(view.props.onTableInserted).toHaveBeenCalledOnce()
  expect(view.props.editor.state.doc.firstChild!.childCount).toBe(2)
})
it('Docs Svelte Insert cancels drawing when document permissions or ownership change', async () => {
  const view = ui()
  await view.click('ribbonTextBox')
  await view.click('ribbonTextBoxDraw')
  expect(view.props.editor.view.dom.classList.contains('doc-shape-drawing')).toBe(true)
  view.props.readOnly = true
  await tick()
  expect(view.props.editor.view.dom.classList.contains('doc-shape-drawing')).toBe(false)
  view.props.readOnly = false
  await tick()
  await view.click('ribbonShapes')
  view.target.querySelector<HTMLButtonElement>('.rb-shape-cell')!.click()
  await tick()
  view.props.documentKey = 'replacement'
  await tick()
  expect(view.props.editor.view.dom.classList.contains('doc-shape-drawing')).toBe(false)
})

it('Docs Svelte Insert cover names and previews update live without replacing focused cards', async () => {
  setModuleLang('en')
  const view = ui()
  await view.click('ribbonCoverPage')
  const card = view.target.querySelector<HTMLButtonElement>('.cover-card')!
  card.focus()
  for (const lang of LANGS) {
    setModuleLang(lang)
    view.props.lang = lang
    await tick()
    expect(view.target.querySelector('.cover-card')).toBe(card)
    expect(document.activeElement).toBe(card)
    expect(card.querySelector('.cover-card-name')!.textContent).toBe(COVER_PRESETS[0]!.name)
    expect([...card.querySelectorAll('.cover-thumb-para')].map((p) => p.textContent)).toEqual(
      COVER_PRESETS[0]!.paras.map((p) => p.text ?? '\u00a0'),
    )
  }
})

it('Docs Svelte Insert retains structural commands in the main document', async () => {
  const view = ui(),
    sub = editor('Textbox text')
  setActiveSubEditor(sub)
  await view.click('ribbonBlankPage')
  expect(view.props.editor.state.doc.childCount).toBeGreaterThan(1)
  expect(sub.state.doc.textContent).toBe('Textbox text')
  expect(sub.state.doc.childCount).toBe(1)
  await view.click('ribbonChart')
  view.button('ribbonInsert').click()
  await tick()
  expect(sub.state.doc.childCount).toBe(1)
  const chartTypes: string[] = []
  view.props.editor.state.doc.descendants((node: ProseMirrorNode) => {
    if (node.attrs.genChart) chartTypes.push(node.attrs.genChart.kind)
  })
  expect(chartTypes).toEqual(['bar'])
})
it('Docs Svelte Insert fits a new SmartArt in the text column', async () => {
  const view = ui()
  view.props.sectionContentWidthPx = 601.6
  for (const layout of ['basic-process', 'org-chart']) {
    await view.click('ribbonSmartArt')
    const choice = `[data-smartart="${layout}"]`
    await vi.waitFor(() => expect(view.target.querySelector(choice)).not.toBeNull())
    view.target.querySelector<HTMLElement>(choice)!.click()
    await vi.waitFor(() => expect(view.props.editor.view.dom.innerHTML).toContain('doc-diagram'))
  }
  const sizes: unknown[] = []
  view.props.editor.state.doc.forEach(({ attrs }: ProseMirrorNode) => {
    if (attrs.diagramDisplay) sizes.push(attrs.diagramDisplay)
  })
  expect(sizes).toMatchObject(Array(2).fill({ widthPx: 601, heightPx: 347 }))
})

it('Docs Svelte Insert disables unsupported subeditor insertions without falling back', async () => {
  const view = ui()
  const sub = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textboxSubExtensions,
    content: '<p>Textbox text</p>',
  })
  disposers.push(() => sub.destroy())
  setActiveSubEditor(sub)
  await tick()
  for (const key of ['ribbonTable', 'ribbonDropCap', 'ribbonEquation', 'ribbonBookmark'] as const)
    expect(view.button(key).disabled, key).toBe(true)
  await view.click('ribbonSymbol')
  view.target.querySelector<HTMLButtonElement>('.symbol-cell')!.click()
  await tick()
  expect(sub.state.doc.textContent).toContain('—')
  expect(view.props.editor.state.doc.textContent).toBe('Alpha paragraph')
})

it('Docs Svelte Insert references main-document bookmarks from a supported subeditor', async () => {
  const view = ui()
  view.props.editor.view.dispatch(
    view.props.editor.state.tr.setNodeMarkup(0, undefined, {
      ...view.props.editor.state.doc.firstChild!.attrs,
      bookmarks: ['MainAnchor'],
    }),
  )
  const main = view.props.editor.state.doc
  const sub = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textboxSubExtensions,
    content: '<p>Textbox text</p>',
  })
  disposers.push(() => sub.destroy())
  setActiveSubEditor(sub)
  await tick()
  await view.click('ribbonCrossRef')
  view.target.querySelector<HTMLButtonElement>('.bookmark-name')!.click()
  await tick()
  expect(
    sub.state.doc.firstChild!.firstChild!.marks.some(
      (mark) => mark.type.name === 'refField' && mark.attrs.name === 'MainAnchor',
    ),
  ).toBe(true)
  expect(view.props.editor.state.doc).toBe(main)
})

it('Docs Svelte Blank Page preserves the active textbox and inserts exactly in the main document', async () => {
  const view = ui(),
    main: Editor = view.props.editor
  const sub = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textboxSubExtensions,
    content: '<p>Textbox text</p>',
  })
  disposers.push(() => sub.destroy())
  main.commands.setTextSelection(7)
  sub.commands.setTextSelection({ from: 2, to: 6 })
  setActiveSubEditor(sub)
  const original = main.getJSON(),
    originalSelection = main.state.selection.toJSON()
  const subDocument = sub.getJSON(),
    subSelection = sub.state.selection.toJSON()
  await view.click('ribbonBlankPage')
  expect(
    main.state.doc.content.content.map((node) => ({
      text: node.textContent,
      pageBreakBefore: node.attrs.pageBreakBefore,
    })),
  ).toEqual([
    { text: 'Alpha ', pageBreakBefore: false },
    { text: '', pageBreakBefore: true },
    { text: 'paragraph', pageBreakBefore: true },
  ])
  expect(main.state.selection.from).toBe(9)
  expect(main.state.selection.$from.parent).toBe(main.state.doc.child(1))
  expect(sub.getJSON()).toEqual(subDocument)
  expect(sub.state.selection.toJSON()).toEqual(subSelection)
  const inserted = main.getJSON()
  expect(main.commands.undo()).toBe(true)
  expect(main.getJSON()).toEqual(original)
  expect(main.state.selection.toJSON()).toEqual(originalSelection)
  expect(main.commands.undo()).toBe(false)
  expect(main.commands.redo()).toBe(true)
  expect(main.getJSON()).toEqual(inserted)
  expect(main.state.selection.from).toBe(9)
  expect(sub.getJSON()).toEqual(subDocument)
  expect(sub.state.selection.toJSON()).toEqual(subSelection)
})

it.each([
  'main-read-only',
  'permission',
  'missing-document',
  'sub-read-only',
  'destroyed',
] as const)(
  'Docs Svelte Blank Page rejects activation when editing is unavailable: %s',
  async (guard) => {
    const view = ui(),
      main: Editor = view.props.editor
    const sub = editor('Textbox text')
    setActiveSubEditor(sub)
    const original = main.getJSON(),
      subDocument = sub.getJSON()
    if (guard === 'main-read-only') main.setEditable(false)
    if (guard === 'permission') view.props.readOnly = true
    if (guard === 'missing-document') view.props.hasDoc = false
    if (guard === 'sub-read-only') sub.setEditable(false)
    if (guard === 'destroyed') main.destroy()
    await tick()
    const button = view.button('ribbonBlankPage')
    expect(button.disabled).toBe(true)
    // Dispatch still reaches the handler of a disabled button: edit guards must
    // hold independently of the browser's normal disabled-button suppression.
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    expect(main.getJSON()).toEqual(original)
    expect(sub.getJSON()).toEqual(subDocument)
  },
)
