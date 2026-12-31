// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { pickMoreColor } from './helpers/more-colors'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { LANGS } from '@gladoffice/i18n'
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import FontGroup from '../src/web-svelte/FontGroup.svelte'
import { docsDialogs } from '../src/web-svelte/docs-dialogs'
import type { FontGroupProps } from '../src/web-svelte/font-group-props'
import { createFontStepper } from '../src/renderer/font-step'
import { stepFontSize } from '../src/renderer/font-sizes'

vi.mock('react', () => {
  throw new Error('The Svelte Font group must not load React')
})
/** The machine has these fonts: the shared picker's probe finds them without a prompt. */
const INSTALLED = ['Arial', 'Georgia', 'Impact', 'Tahoma', 'Verdana']
class FakeFontFace {
  constructor(
    _family: string,
    private src: string,
  ) {}
  load() {
    return INSTALLED.some((name) => this.src === `local(${JSON.stringify(name)})`)
      ? Promise.resolve(this)
      : Promise.reject(new Error('not installed'))
  }
}
const disposers: (() => void | Promise<void>)[] = []
beforeEach(() => {
  resetDeviceFonts()
  vi.stubGlobal('FontFace', FakeFontFace)
})
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})
function editorWith(
  attrs: Record<string, unknown>[] = [{ fontAscii: 'Calibri', sizeHalfPoints: 24 }],
  text?: string,
) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: attrs.map((attrs, i) => ({
            type: 'text',
            text: text ?? `run${i} `,
            marks: [{ type: 'docTextStyle', attrs }],
          })),
        },
      ],
    },
  })
  editor.commands.selectAll()
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function ui(overrides: Partial<FontGroupProps> = {}) {
  const editor = overrides.editor ?? editorWith()
  const props: FontGroupProps = createComponentProps({
    editor,
    fs: computeFormatState(editor),
    lang: 'en',
    hasDoc: true,
    canEdit: true,
    readOnly: false,
    documentKey: 'first',
    dropdown: null,
    stepFontSize: vi.fn(),
    setDropdown: (update: (old: string | null) => string | null) => {
      props.dropdown = update(props.dropdown ?? null)
    },
    penColor: 'FF0000',
    onPenColorChange: (color: string | null) => {
      props.penColor = color
    },
    penHighlight: 'yellow',
    onPenHighlightChange: (highlight: string) => {
      props.penHighlight = highlight
    },
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(FontGroup, { target, props })
  flushSync()
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  disposers.unshift(dispose)
  const button = (key: StringKey, selector = 'button') =>
    [...target.querySelectorAll<HTMLButtonElement>(selector)].find(
      (element) =>
        element.getAttribute('aria-label') === translate(props.lang, key) ||
        element.textContent?.trim() === translate(props.lang, key),
    )!
  const click = async (key: StringKey, selector?: string) => {
    button(key, selector).click()
    await tick()
  }
  const font = () => target.querySelector<HTMLInputElement>('.rb-font-family')!
  const size = () => target.querySelector<HTMLInputElement>('.rb-font-size')!
  const refresh = () => {
    props.fs = computeFormatState(props.activeEditor ?? props.editor)
    flushSync()
  }
  return { props, target, button, click, font, size, refresh, dispose }
}
async function type(input: HTMLInputElement, value: string, options: InputEventInit = {}) {
  input.value = value
  input.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertText', ...options }),
  )
  await tick()
}
function key(input: HTMLElement, key: string, options: KeyboardEventInit = {}) {
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
  )
  flushSync()
}
function attrs(editor: Editor) {
  return editor.getAttributes('docTextStyle')
}
/** The shared picker's font rows in the open menu, in order. */
function menuFamilies(target: HTMLElement) {
  return [
    ...target.querySelectorAll<HTMLElement>(
      '.rb-font-family-menu [role="option"][data-font-family]',
    ),
  ].map((row) => row.dataset.fontFamily!)
}
const fontRow = (target: HTMLElement, family: string) =>
  target.querySelector<HTMLElement>(`.rb-font-family-menu [data-font-family="${family}"]`)
/** Waits until the picker's probe has listed the installed fonts. */
const probed = (target: HTMLElement) =>
  vi.waitFor(() => expect(target.querySelector('[data-group="device"]')).not.toBeNull())

it('completes font prefixes and navigates the shared font menu without applying drafts', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'ge')
  expect(view.font().value).toBe('Georgia')
  expect([view.font().selectionStart, view.font().selectionEnd]).toEqual([2, 7])
  await probed(view.target)
  // the menu is filtered by the typed text, with the completed family highlighted
  const families = menuFamilies(view.target)
  expect(families[0]).toBe('Georgia')
  expect(families.every((family) => family.toLowerCase().includes('ge'))).toBe(true)
  expect(view.target.querySelector('.rb-font-family-menu .row.active')?.textContent).toContain(
    'Georgia',
  )
  key(view.font(), 'ArrowDown')
  expect(view.font().value).toBe(families[1])
  expect(document.activeElement).toBe(view.font())
  key(view.font(), 'ArrowUp')
  expect(view.font().value).toBe('Georgia')
  key(view.font(), 'Escape')
  expect(view.font().value).toBe('Calibri')
  expect(attrs(view.props.editor).fontAscii).toBe('Calibri')
  await type(view.font(), 'ta')
  key(view.font(), 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Tahoma')
})

it('ignores composition and restores drafts on Escape and blur', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'ge', { isComposing: true })
  expect(view.font().value).toBe('ge')
  key(view.font(), 'Enter', { isComposing: true })
  expect(attrs(view.props.editor).fontAscii).toBe('Calibri')
  view.font().blur()
  await tick()
  expect(view.font().value).toBe('Calibri')
  view.size().focus()
  await type(view.size(), '30')
  key(view.size(), 'Enter', { isComposing: true })
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(24)
  key(view.size(), 'Escape')
  expect(view.size().value).toBe('12')
})
it('preserves latent Latin fonts on unchanged Enter and writes both slots for East Asian choices', async () => {
  const editor = editorWith(
    [{ fontAscii: 'Arial', font: 'SimSun', eastAsiaFont: 'SimSun' }],
    '\u4e2d\u6587',
  )
  const view = ui({ editor, fs: { ...computeFormatState(editor), fontFamily: 'SimSun' } })
  key(view.font(), 'Enter')
  expect(attrs(editor).fontAscii).toBe('Arial')
  await type(view.font(), 'SimHei', { inputType: 'insertFromPaste' })
  key(view.font(), 'Enter')
  expect(attrs(editor)).toMatchObject({
    font: 'SimHei',
    fontAscii: 'SimHei',
    eastAsiaFont: 'SimHei',
    eaSlotEmpty: false,
  })
  await type(view.font(), 'Georgia')
  key(view.font(), 'Enter')
  expect(attrs(editor)).toMatchObject({ fontAscii: 'Georgia', eastAsiaFont: 'SimHei' })
})
it('normalizes mixed sizes with typed, named and half-point values', async () => {
  const editor = editorWith([{ sizeHalfPoints: 24 }, { sizeHalfPoints: 28 }])
  const view = ui({ editor })
  expect(view.size().value).toBe('')
  await type(view.size(), '12')
  key(view.size(), 'Enter')
  view.refresh()
  expect(view.props.fs.fontSizeMixed).toBe(false)
  view.props.lang = 'zh'
  await tick()
  await type(view.size(), '\u5c0f\u56db')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(24)
  await type(view.size(), '13.5pt')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(27)
  await type(view.size(), 'invalid')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(27)
})
it('docs: the font size field shows its unit', async () => {
  const editor = editorWith([{ sizeHalfPoints: 21 }])
  const view = ui({ editor, lang: 'zh' })
  // the unit box arrives just after the first paint (docs-dialogs.ts)
  await docsDialogs.unitBox.load()
  flushSync()
  const unit = view.target.querySelector<HTMLElement>('.gladoffice-unit')!
  expect(unit.textContent).toBe('pt')
  expect(view.size().getAttribute('aria-describedby')).toBe(unit.id)
  // the box shows the number; the list keeps the named sizes
  expect(view.size().value).toBe('10.5')
  await view.click('ribbonFontSizeTip', '.rb-combo-caret')
  const names = [...view.target.querySelectorAll('.rb-font-size-menu button')].map(
    (button) => button.textContent,
  )
  expect(names).toContain('五号')
  view.size().focus()
  await type(view.size(), '12 pt')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(24)
  await type(view.size(), '五号')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(21)
  await type(view.size(), '14磅')
  key(view.size(), 'Enter')
  expect(attrs(editor).sizeHalfPoints).toBe(28)
})
it('keeps inactive selection visible only while a combobox owns focus', async () => {
  const view = ui()
  view.font().focus()
  expect(view.props.editor.view.dom.querySelector('.doc-inactive-selection')).not.toBeNull()
  view.font().blur()
  await tick()
  expect(view.props.editor.view.dom.querySelector('.doc-inactive-selection')).toBeNull()
  view.size().focus()
  expect(view.props.editor.view.dom.querySelector('.doc-inactive-selection')).not.toBeNull()
  await view.dispose()
  expect(view.props.editor.view.dom.querySelector('.doc-inactive-selection')).toBeNull()
})
it('returns focus to the document at once so a later frame never takes it from the next control', async () => {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  const view = ui()
  const focus = vi.spyOn(view.props.editor.view.dom, 'focus')
  const commit = async (input: HTMLInputElement, text: string, press: string) => {
    focus.mockClear()
    input.focus()
    await type(input, text)
    key(input, press)
    // the document has focus before the key handler returns
    expect(focus).toHaveBeenCalled()
    // the user moves on before the next frame: no frame takes focus back
    view.size().focus()
    focus.mockClear()
    for (const frame of frames.splice(0)) frame(performance.now())
    expect(focus).not.toHaveBeenCalled()
  }
  await commit(view.font(), 'Georgia', 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Georgia')
  await commit(view.font(), 'Verdana', 'Escape')
  await commit(view.size(), '13.5', 'Enter')
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(27)
  await commit(view.size(), '20', 'Escape')
  await commit(view.size(), 'invalid', 'Enter')
  expect(attrs(view.props.editor)).toMatchObject({ fontAscii: 'Georgia', sizeHalfPoints: 27 })
})
it('keeps a menu press alive through blur and cancels abandoned drafts', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'im')
  await probed(view.target)
  const item = fontRow(view.target, 'Impact')!
  item.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  view.font().blur()
  await tick()
  expect(view.target.querySelector('.rb-font-family-menu')).not.toBeNull()
  item.click()
  await tick()
  expect(attrs(view.props.editor).fontAscii).toBe('Impact')
  expect(view.target.querySelector('.rb-font-family-menu')).toBeNull()
})
for (const [command, label] of [
  ['bold', 'ribbonBoldTip'],
  ['italic', 'ribbonItalicTip'],
  ['underline', 'ribbonUnderlineTip'],
  ['strike', 'ribbonStrikethrough'],
] as const) {
  it(`applies and removes ${command} through Home commands`, async () => {
    const view = ui()
    await view.click(label)
    expect(view.props.editor.isActive(command)).toBe(true)
    view.refresh()
    expect(view.button(label).getAttribute('aria-pressed')).toBe('true')
    await view.click(label)
    expect(view.props.editor.isActive(command)).toBe(false)
  })
}
it('applies vertical alignment and clear formatting through Home commands', async () => {
  const view = ui()
  await view.click('ribbonSubscript')
  expect(attrs(view.props.editor).vertAlign).toBe('subscript')
  await view.click('ribbonSuperscript')
  expect(attrs(view.props.editor).vertAlign).toBe('superscript')
  await view.click('ribbonSuperscript')
  expect(attrs(view.props.editor).vertAlign).toBeNull()
  await view.click('ribbonBoldTip')
  await view.click('ribbonClearFormatting')
  expect(view.props.editor.isActive('bold')).toBe(false)
  expect(view.props.editor.isActive('docTextStyle')).toBe(false)
})
it('applies case transformations and exposes width conversion only in its existing languages', async () => {
  const view = ui({ editor: editorWith([{}], 'Hello world') })
  await view.click('ribbonChangeCase')
  expect(view.button('ribbonCaseFullWidth')).toBeUndefined()
  await view.click('ribbonCaseUpper')
  expect(view.props.editor.getText()).toBe('HELLO WORLD')
  view.props.lang = 'ja'
  await tick()
  await view.click('ribbonChangeCase')
  await view.click('ribbonCaseFullWidth')
  expect(view.props.editor.getText()).toBe(
    '\uff28\uff25\uff2c\uff2c\uff2f\u3000\uff37\uff2f\uff32\uff2c\uff24',
  )
})
it("changes the case of a text box's text by the document's language", async () => {
  const editor = editorWith([{}], 'ana metin')
  editor.storage.listNumbering.docDefaults = { lang: 'tr-TR' }
  const box = editorWith([{}], 'istanbul')
  const view = ui({ editor, activeEditor: box })
  await view.click('ribbonChangeCase')
  await view.click('ribbonCaseUpper')
  expect(box.getText()).toBe('İSTANBUL')
})
it('merges color and highlight patches without overwriting other run formatting', async () => {
  const editor = editorWith([
    { fontAscii: 'Arial', sizeHalfPoints: 24 },
    { fontAscii: 'Georgia', sizeHalfPoints: 28 },
  ])
  const view = ui({ editor, penColor: 'AABBCC' })
  await view.click('ribbonFontColor', '.rb-color-btn')
  await view.click('ribbonHighlightColors', '.rb-color-caret')
  const green = view.target.querySelector<HTMLButtonElement>(
    '.color-highlight-swatch[aria-label="green"]',
  )!
  green.click()
  await tick()
  const runs = editor.state.doc.firstChild!
  expect(
    runs.child(0).marks.find((mark) => mark.type.name === 'docTextStyle')!.attrs,
  ).toMatchObject({ fontAscii: 'Arial', sizeHalfPoints: 24, color: 'AABBCC', highlight: 'green' })
  expect(
    runs.child(1).marks.find((mark) => mark.type.name === 'docTextStyle')!.attrs,
  ).toMatchObject({ fontAscii: 'Georgia', sizeHalfPoints: 28, color: 'AABBCC', highlight: 'green' })
  view.refresh()
  await view.click('ribbonTextHighlightColor')
  expect(attrs(editor).highlight).toBeNull()
  await view.click('ribbonFontColor', '.rb-color-caret')
  await view.click('ribbonAutomatic')
  expect(attrs(editor).color).toBeNull()
})
it('routes font commands to the active subeditor', async () => {
  const body = editorWith()
  const sub = editorWith([{ fontAscii: 'Arial' }])
  const view = ui({ editor: body, activeEditor: sub, fs: computeFormatState(sub) })
  await view.click('ribbonBoldTip')
  expect(sub.isActive('bold')).toBe(true)
  expect(body.isActive('bold')).toBe(false)
  await type(view.font(), 'Georgia')
  key(view.font(), 'Enter')
  expect(attrs(sub).fontAscii).toBe('Georgia')
  expect(attrs(body).fontAscii).toBe('Calibri')
})
for (const transition of ['readonly', 'permission', 'document', 'target', 'destroy'] as const) {
  it(`cancels open menus and drafts on ${transition} and refuses retained handlers`, async () => {
    const view = ui()
    view.font().focus()
    await type(view.font(), 'ge')
    await probed(view.target)
    const item = fontRow(view.target, 'Georgia')!
    const before = view.props.editor.state.doc
    if (transition === 'readonly') view.props.readOnly = true
    else if (transition === 'permission') view.props.editor.setEditable(false)
    else if (transition === 'document') view.props.documentKey = 'second'
    else if (transition === 'target') view.props.activeEditor = editorWith()
    else view.props.editor.destroy()
    item.click()
    await tick()
    expect(view.props.editor.state.doc).toBe(before)
    expect(view.target.querySelector('[data-rb-panel]')).toBeNull()
    expect(view.font().value).toBe('Calibri')
  })
}
it('preserves drafts and focus across all 21 live languages and same-document rerenders', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'Custom draft', { inputType: 'insertFromPaste' })
  view.font().setSelectionRange(2, 5)
  for (const lang of LANGS) {
    Object.assign(view.props, { lang, documentKey: 'first', fs: { ...view.props.fs } })
    await tick()
    expect(document.activeElement).toBe(view.font())
    expect(view.font().value).toBe('Custom draft')
    expect([view.font().selectionStart, view.font().selectionEnd]).toEqual([2, 5])
    expect(view.font().getAttribute('aria-label')).toBe(translate(lang, 'ribbonFontFamilyTip'))
  }
})
it("lists every device font only after the picker's own click and asks again after a denial", async () => {
  const query = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
    .mockResolvedValueOnce([{ family: 'My local font' }, { family: 'Wingdings' }])
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  const view = ui()
  view.font().focus()
  await type(view.font(), 'qz', { inputType: 'insertFromPaste' })
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  // opening the menu and typing never ask
  expect(query).not.toHaveBeenCalled()
  const listAll = () => view.target.querySelector<HTMLElement>('[data-font-list-all]')!
  listAll().click()
  expect(query).toHaveBeenCalledOnce()
  await new Promise((resolve) => setTimeout(resolve, 0))
  // a denial is not remembered: the row stays and asks again
  expect(listAll()).not.toBeNull()
  listAll().click()
  expect(query).toHaveBeenCalledTimes(2)
  await vi.waitFor(() => expect(fontRow(view.target, 'My local font')).not.toBeNull())
  fontRow(view.target, 'My local font')!.click()
  expect(attrs(view.props.editor).fontAscii).toBe('My local font')
})
it('delegates size steps to the persistent controller and preserves explicit size commits', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const editor = editorWith()
  editor.commands.setTextSelection(2)
  const stepper = createFontStepper({
    target: () => editor,
    canEdit: () => editor.isEditable,
    size: () => computeFormatState(editor).fontSizePt,
  })
  disposers.push(() => stepper.dispose())
  const step = vi.fn((direction: 1 | -1) =>
    stepper.step((base) => stepFontSize(base, direction, 'en')),
  )
  const view = ui({ editor, stepFontSize: step })
  await view.click('ribbonGrowFont')
  await view.click('ribbonGrowFont')
  expect(step).toHaveBeenCalledTimes(2)
  await type(view.size(), '20')
  key(view.size(), 'Enter')
  vi.advanceTimersByTime(300)
  expect(attrs(editor).sizeHalfPoints).toBe(40)
  await view.dispose()
  step(-1)
  vi.advanceTimersByTime(300)
  expect(attrs(editor).sizeHalfPoints).toBe(36)
})
it('keeps the font box focused while the shared picker is open', async () => {
  const view = ui()
  view.font().focus()
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  await probed(view.target)
  expect(document.activeElement).toBe(view.font())
  // the picker has no search box of its own: the font box drives it
  expect(view.target.querySelector('.rb-font-family-menu input')).toBeNull()
  key(view.font(), 'ArrowDown')
  expect(document.activeElement).toBe(view.font())
  expect(view.font().value).toBe(menuFamilies(view.target)[0])
})

it('refuses a pending Enter when the document changes before the cancellation effect', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'Georgia')
  view.props.documentKey = 'replaced'
  key(view.font(), 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Calibri')
})

it('refuses a pending size Enter when the active target changes before cancellation', async () => {
  const view = ui()
  view.size().focus()
  await type(view.size(), '30')
  const sub = editorWith([{ sizeHalfPoints: 28 }])
  view.props.activeEditor = sub
  key(view.size(), 'Enter')
  expect(attrs(sub).sizeHalfPoints).toBe(28)
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(24)
})
it('a size typed in another unit before the parser is there applies once it is', async () => {
  let arrive = () => {}
  const parser = docsDialogs.unitParser
  const units = await parser.load()
  const component = vi.spyOn(parser, 'component', 'get').mockReturnValue(undefined)
  vi.spyOn(parser, 'load').mockImplementation(
    () =>
      new Promise((resolve) => {
        arrive = () => {
          component.mockReturnValue(units)
          resolve(units)
        }
      }),
  )
  const view = ui()
  const sizes = () => computeFormatState(view.props.editor).fontSizePt
  const enter = async () => {
    view.size().focus()
    await type(view.size(), '20px')
    key(view.size(), 'Enter')
  }
  await enter()
  expect(view.size().value).toBe('20px')
  // left before the parser came: dropped, as any draft of this field
  view.size().blur()
  arrive()
  await tick()
  expect(sizes()).toBe(12)
  // another place in the text selected meanwhile: dropped too
  component.mockReturnValue(undefined)
  await enter()
  const { editor } = view.props
  const { doc, selection } = editor.state
  const select = (next: typeof selection) =>
    editor.view.dispatch(editor.state.tr.setSelection(next))
  select(TextSelection.create(doc, selection.from, selection.from + 1))
  arrive()
  await tick()
  expect(editor.state.doc.eq(doc)).toBe(true)
  expect(view.size().value).not.toBe('20px')
  select(selection)
  component.mockReturnValue(undefined)
  await enter()
  arrive()
  await tick()
  expect(sizes()).toBe(15)
})

for (const menu of ['fontSize', 'case', 'highlight', 'color'] as const) {
  it(`fences the open ${menu} menu before permission changes render`, async () => {
    const view = ui()
    if (menu === 'fontSize') await view.click('ribbonFontSizeTip', '.rb-combo-caret')
    if (menu === 'case') await view.click('ribbonChangeCase')
    if (menu === 'highlight') await view.click('ribbonHighlightColors')
    if (menu === 'color') await view.click('ribbonFontColor', '.rb-color-caret')
    const item = view.target.querySelector<HTMLButtonElement>('[data-rb-panel] button')!
    expect(item).not.toBeNull()
    const before = view.props.editor.state.doc
    view.props.canEdit = false
    item.click()
    await tick()
    expect(view.props.editor.state.doc).toBe(before)
    expect(view.props.dropdown).toBeNull()
    expect(view.target.querySelector('[data-rb-panel]')).toBeNull()
  })
}
it('cancels menu drafts on Escape, outside presses and window blur', async () => {
  const view = ui()
  await view.click('ribbonChangeCase')
  key(view.target.querySelector<HTMLButtonElement>('.case-menu button')!, 'Escape')
  expect(view.props.dropdown).toBeNull()
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  await tick()
  expect(view.props.dropdown).toBeNull()
  view.size().focus()
  await type(view.size(), '99')
  window.dispatchEvent(new Event('blur'))
  await tick()
  expect(view.size().value).toBe('12')
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(24)
})
it('commits theme and custom colors through the shared palette and reports remembered pens', async () => {
  const onPenColorChange = vi.fn()
  const onPenHighlightChange = vi.fn()
  const view = ui({ onPenColorChange, onPenHighlightChange })
  await view.click('ribbonFontColor', '.rb-color-caret')
  const swatch = view.target.querySelector<HTMLButtonElement>('[data-pos="0-4"]')!
  swatch.click()
  await tick()
  expect(attrs(view.props.editor).color).toBe('156082')
  expect(onPenColorChange).toHaveBeenLastCalledWith('156082')
  await view.click('ribbonFontColor', '.rb-color-caret')
  await pickMoreColor(view.target, '#aabbcc')
  await tick()
  expect(attrs(view.props.editor).color).toBe('AABBCC')
  expect(onPenColorChange).toHaveBeenLastCalledWith('AABBCC')
  await view.click('ribbonHighlightColors')
  view.target.querySelector<HTMLButtonElement>('[aria-label="darkBlue"]')!.click()
  await tick()
  expect(onPenHighlightChange).toHaveBeenCalledWith('darkBlue')
  await view.click('ribbonHighlightColors')
  await view.click('ribbonNoColor')
  expect(attrs(view.props.editor).highlight).toBeNull()
})
it('does not autocomplete deletion, pasted text or a nonterminal insertion', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'ge', { inputType: 'deleteContentBackward' })
  expect(view.font().value).toBe('ge')
  await type(view.font(), 'ge', { inputType: 'insertFromPaste' })
  expect(view.font().value).toBe('ge')
  view.font().value = 'ge'
  view.font().setSelectionRange(1, 1)
  view.font().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  await tick()
  expect(view.font().value).toBe('ge')
})

it('preserves a font draft when the same opaque document key is reassigned by React', async () => {
  const documentKey = { file: 'stable-document' }
  const view = ui({ documentKey })
  view.font().focus()
  await type(view.font(), 'Custom draft', { inputType: 'insertFromPaste' })
  Object.assign(view.props, { documentKey, fs: { ...view.props.fs } })
  await tick()
  expect(document.activeElement).toBe(view.font())
  expect(view.font().value).toBe('Custom draft')
  expect(view.props.dropdown).toBe('fontFamily')
})

it('preserves the focused size option across all 21 live languages', async () => {
  const view = ui()
  await view.click('ribbonFontSizeTip', '.rb-combo-caret')
  const option = [
    ...view.target.querySelectorAll<HTMLButtonElement>('.rb-font-size-menu button'),
  ].find((button) => button.textContent === '14')!
  option.focus()
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(option)
    expect(option.isConnected).toBe(true)
  }
  option.click()
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(28)
})
it('preserves a focused size draft across all 21 live languages', async () => {
  const view = ui()
  view.size().focus()
  await type(view.size(), '13.5')
  view.size().setSelectionRange(1, 3)
  for (const lang of LANGS) {
    view.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(view.size())
    expect(view.size().value).toBe('13.5')
    expect([view.size().selectionStart, view.size().selectionEnd]).toEqual([1, 3])
  }
})

it.each(['document', 'permission', 'readonly', 'snapshot'] as const)(
  'disables every Font control without %s editing authority',
  async (kind) => {
    const view = ui()
    if (kind === 'document') view.props.hasDoc = false
    else if (kind === 'permission') view.props.canEdit = false
    else if (kind === 'readonly') view.props.readOnly = true
    else view.props.fs = { ...view.props.fs, editable: false }
    await tick()
    for (const control of view.target.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      'button, input',
    ))
      expect(control.disabled).toBe(true)
    view.button('ribbonGrowFont').click()
    expect(view.props.stepFontSize).not.toHaveBeenCalled()
  },
)
it('ignores a device font enumeration that finishes after the group unmounts', async () => {
  let resolve!: (fonts: unknown[]) => void
  const query = vi.fn(() => new Promise<unknown[]>((done) => (resolve = done)))
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  const view = ui()
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  view.target.querySelector<HTMLElement>('[data-font-list-all]')!.click()
  await view.dispose()
  resolve([{ family: 'Late font' }])
  await tick()
  expect(view.target.childElementCount).toBe(0)
  expect(attrs(view.props.editor).fontAscii).toBe('Calibri')
})

it('keeps combobox drafts when only the suggestion caret closes', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'ge')
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  expect(view.props.dropdown).toBeNull()
  expect(view.font().value).toBe('Georgia')
  await view.click('ribbonFontFamilyTip', '.rb-combo-caret')
  expect(view.font().value).toBe('Georgia')
  key(view.font(), 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Georgia')
  view.size().focus()
  await type(view.size(), '13.5')
  await view.click('ribbonFontSizeTip', '.rb-combo-caret')
  await view.click('ribbonFontSizeTip', '.rb-combo-caret')
  expect(view.size().value).toBe('13.5')
  key(view.size(), 'Enter')
  expect(attrs(view.props.editor).sizeHalfPoints).toBe(27)
})

it('the ribbon font box applies an Office font that is not installed', async () => {
  const view = ui()
  view.font().focus()
  await type(view.font(), 'a')
  await probed(view.target)
  // Cambria is not installed: the box completes it from the common Office families, and
  // the menu lists it drawn with its metric-compatible face (fonts.md, Two groups)
  await type(view.font(), 'camb')
  expect(view.font().value).toBe('Cambria')
  expect(menuFamilies(view.target)).toContain('Cambria')
  key(view.font(), 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Cambria')
  // and any typed name, listed nowhere
  await type(view.font(), 'Studio Grotesk Text', { inputType: 'insertFromPaste' })
  key(view.font(), 'Enter')
  expect(attrs(view.props.editor).fontAscii).toBe('Studio Grotesk Text')
})
