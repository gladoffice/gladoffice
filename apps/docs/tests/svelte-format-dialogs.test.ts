// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { LANGS } from '@gladoffice/i18n'
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import type { StyleInfo } from '@gladoffice/docx-engine'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { setMeasurementUnit } from '../src/renderer/units'
import FontDialog from '../src/web-svelte/FontDialog.svelte'
import ParagraphDialog from '../src/web-svelte/ParagraphDialog.svelte'
import Dropdown from '../src/web-svelte/DialogDropdown.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { openColorWell, typeMoreColor } from './helpers/more-colors'

vi.mock('react', () => {
  throw new Error('Svelte format dialogs must not load React')
})
/** The machine has these fonts: the shared picker's probe finds them without a prompt. */
const INSTALLED = ['Arial', 'Wingdings']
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
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setMeasurementUnit(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})
function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(instance)
      target.remove()
    }
  }
  disposers.push(dispose)
  return { target, props, dispose }
}
function makeEditor(content?: JSONContent, textbox = false) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textbox ? textboxSubExtensions : editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: content ?? {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Target' }] }],
    },
  })
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  editor.commands.selectAll()
  return editor
}
function click(element: HTMLElement) {
  // a press leaves the field that is typed in before its click
  const field = document.activeElement
  if (field instanceof HTMLInputElement && field !== element) flushSync(() => field.blur())
  flushSync(() => element.click())
}
function input(target: HTMLElement, label: string, index = 0) {
  return (
    [...target.querySelectorAll('label')]
      .filter((item) => item.textContent?.replace(/\s/g, '') === label.replace(/\s/g, ''))
      .at(index)
      ?.querySelector('input') ??
    target.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  )
}
function type(field: HTMLInputElement, value: string) {
  flushSync(() => {
    field.focus()
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function key(target: EventTarget, value: string, shiftKey = false) {
  flushSync(() =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true }),
    ),
  )
}
function pick(target: HTMLElement, label: string, value: string) {
  click(target.querySelector<HTMLElement>(`.gs-dd-btn[aria-label="${label}"]`)!)
  click(target.querySelector<HTMLElement>(`.gs-dd-item[data-value="${value}"]`)!)
}
/** A font row of the open shared picker, once listed. */
function fontRow(target: HTMLElement, family: string) {
  return vi.waitFor(() => {
    const row = target.querySelector<HTMLElement>(`[role="option"][data-font-family="${family}"]`)
    expect(row).not.toBeNull()
    return row!
  })
}
/** Picks a font in the font field labelled `label` through the shared picker. */
async function pickFont(target: HTMLElement, label: string, family: string) {
  click(target.querySelector<HTMLElement>(`.gs-dd-btn[aria-label="${label}"]`)!)
  click(await fontRow(target, family))
}
function tab(target: HTMLElement, index: number) {
  click(target.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]!)
}
function attrs(editor: Editor) {
  return editor.state.doc.firstChild!.firstChild!.marks.find(
    (mark) => mark.type.name === 'docTextStyle',
  )!.attrs
}
function font(editor = makeEditor()) {
  return {
    editor,
    ...render(FontDialog, { editor, onClose: vi.fn(), lang: 'en' } as ComponentProps<
      typeof FontDialog
    >),
  }
}
function paragraph(editor = makeEditor(), styles?: Map<string, StyleInfo>) {
  return {
    editor,
    ...render(ParagraphDialog, { editor, styles, onClose: vi.fn(), lang: 'en' } as ComponentProps<
      typeof ParagraphDialog
    >),
  }
}

it('Svelte Paragraph dialog applies explicitly reselected alignment to mixed paragraphs', () => {
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { align: 'left', spaceAfter: 240 },
        content: [{ type: 'text', text: 'First' }],
      },
      {
        type: 'docParagraph',
        attrs: { align: 'right', spaceAfter: 0 },
        content: [{ type: 'text', text: 'Second' }],
      },
    ],
  })
  const before = editor.state.doc
  const { target } = paragraph(editor)
  expect(target.querySelector('[aria-label="Alignment"]')!.getAttribute('data-value')).toBe('right')
  pick(target, 'Alignment', 'right')
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.child(0).attrs).toMatchObject({ align: 'right', spaceAfter: 240 })
  expect(editor.state.doc.child(1).attrs).toMatchObject({ align: 'right', spaceAfter: 0 })
  editor.commands.undo()
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Svelte Paragraph dialog applies explicitly restored spacing and indents to mixed paragraphs', () => {
  setMeasurementUnit('pt')
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { indentLeft: 720, spaceAfter: 240, lineSpacing: 2 },
        content: [{ type: 'text', text: 'First' }],
      },
      {
        type: 'docParagraph',
        attrs: { indentLeft: 0, spaceAfter: 0, lineSpacing: 1 },
        content: [{ type: 'text', text: 'Second' }],
      },
    ],
  })
  const { target } = paragraph(editor)
  pick(target, 'Line spacing', 'double')
  pick(target, 'Line spacing', 'single')
  type(input(target, 'Left indent'), '0')
  type(input(target, 'Space afterpt'), '12')
  type(input(target, 'Space afterpt'), '0')
  click(target.querySelector('.gladoffice-dialog-primary')!)
  for (let index = 0; index < 2; index++)
    expect(editor.state.doc.child(index).attrs).toMatchObject({
      indentLeft: 0,
      spaceAfter: 0,
      lineSpacing: null,
    })
})

it('a refused length leaves the indents of mixed paragraphs as they were', () => {
  setMeasurementUnit('pt')
  const paragraphWith = (attrs: Record<string, unknown>) => ({
    type: 'docParagraph',
    attrs,
    content: [{ type: 'text', text: 'Words' }],
  })
  const editor = makeEditor({
    type: 'doc',
    content: [
      paragraphWith({ indentLeft: 720, indentFirstLine: 200 }),
      paragraphWith({ indentLeft: 240, indentFirstLine: 400 }),
    ],
  })
  const before = editor.state.doc
  const { target } = paragraph(editor)
  for (const label of ['Left indent', 'By']) {
    const field = input(target, label)
    const shown = field.value
    for (const typed of ['2', '2e', '2em']) type(field, typed)
    flushSync(() => field.blur())
    expect(field.value).toBe(shown)
  }
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('a length typed again in another unit, then OK pressed with the field still focused, applies', () => {
  setMeasurementUnit('pt')
  const paragraphWith = (indentLeft: number) => ({
    type: 'docParagraph',
    attrs: { indentLeft },
    content: [{ type: 'text', text: 'Words' }],
  })
  const editor = makeEditor({ type: 'doc', content: [paragraphWith(720), paragraphWith(0)] })
  const { target } = paragraph(editor)
  const field = input(target, 'Left indent')
  expect(field.value).toBe('0')
  flushSync(() => field.focus())
  type(field, '0pt')
  const ok = target.querySelector<HTMLElement>('.gladoffice-dialog-primary')!
  // iOS moves no focus to a pressed button
  flushSync(() => ok.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true })))
  flushSync(() => ok.click())
  const left: unknown[] = []
  editor.state.doc.forEach((node) => void left.push(node.attrs.indentLeft ?? 0))
  expect(left).toEqual([0, 0])
})

it('docs: the Paragraph dialog shows pt in space before/after and × or pt in line spacing', () => {
  setMeasurementUnit('cm')
  const { editor, target } = paragraph()
  const unitOf = (label: string) => {
    const field = target.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    return document.getElementById(field.getAttribute('aria-describedby')!)?.textContent
  }
  expect(unitOf('Space before')).toBe('pt')
  expect(unitOf('Space after')).toBe('pt')
  expect(unitOf('Left indent')).toBe('cm')
  expect(target.querySelector('.para-unit')).toBeNull()
  pick(target, 'Line spacing', 'multiple')
  expect(unitOf('At')).toBe('×')
  pick(target, 'Line spacing', 'exact')
  expect(unitOf('At')).toBe('pt')
  type(input(target, 'At'), '24px')
  const after = target.querySelector<HTMLInputElement>('input[aria-label="Space after"]')!
  type(after, '0.5 cm')
  flushSync(() => after.blur())
  expect(after.value).toBe('14.2')
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.firstChild!.attrs).toMatchObject({
    lineRule: 'exact',
    lineRawTwips: 360,
    spaceAfter: 283,
  })
})

it('Svelte Paragraph dialog applies explicitly restored pagination flags to mixed paragraphs', () => {
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { keepNext: true, keepLines: true },
        content: [{ type: 'text', text: 'First' }],
      },
      {
        type: 'docParagraph',
        attrs: { keepNext: false, keepLines: false },
        content: [{ type: 'text', text: 'Second' }],
      },
    ],
  })
  const { target } = paragraph(editor)
  tab(target, 1)
  click(input(target, 'Keep with next'))
  click(input(target, 'Keep with next'))
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.child(0).attrs).toMatchObject({ keepNext: false, keepLines: true })
  expect(editor.state.doc.child(1).attrs).toMatchObject({ keepNext: false, keepLines: false })
})

it('Svelte Font dialog preserves mixed runs and applies both tabs in one undo step', () => {
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'Large ',
            marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 56, color: 'FF0000' } }],
          },
          {
            type: 'text',
            text: 'small',
            marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 20, fontAscii: 'Arial' } }],
          },
        ],
      },
    ],
  })
  const original = editor.state.doc.toJSON()
  const { target } = font(editor)
  click(input(target, 'Small caps'))
  pick(target, 'Font style', 'boldItalic')
  tab(target, 1)
  type(input(target, 'Scale'), '150')
  pick(target, 'Spacing', 'expanded')
  type(input(target, 'Bypt', 0), '2')
  let transactions = 0
  editor.on('transaction', ({ transaction }) => {
    if (transaction.docChanged) transactions++
  })
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(transactions).toBe(1)
  const runs = [...Array(editor.state.doc.firstChild!.childCount)].map((_, index) =>
    editor.state.doc.firstChild!.child(index),
  )
  expect(runs[0].marks.find((mark) => mark.type.name === 'docTextStyle')!.attrs).toMatchObject({
    sizeHalfPoints: 56,
    color: 'FF0000',
    caps: 'small',
    charScalePct: 150,
    charSpacingTwips: 40,
  })
  expect(runs[1].marks.find((mark) => mark.type.name === 'docTextStyle')!.attrs).toMatchObject({
    sizeHalfPoints: 20,
    fontAscii: 'Arial',
    caps: 'small',
    charScalePct: 150,
  })
  expect(
    runs.every(
      (run) =>
        run.marks.some((mark) => mark.type.name === 'bold') &&
        run.marks.some((mark) => mark.type.name === 'italic'),
    ),
  ).toBe(true)
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(original)
})

it('Svelte Font dialog preserves every effect and character-spacing option', async () => {
  const { editor, target } = font()
  for (const label of [
    'Underline',
    'Strikethrough',
    'Double strikethrough',
    'Small caps',
    'Hidden',
  ])
    click(input(target, label))
  click(input(target, 'All caps'))
  expect(input(target, 'Small caps').checked).toBe(false)
  click(input(target, 'Superscript'))
  click(input(target, 'Subscript'))
  expect(input(target, 'Superscript').checked).toBe(false)
  await openColorWell(target, 'Font color')
  await typeMoreColor(target, '#123456')
  pick(target, 'Size', '14')
  const preview = target.querySelector<HTMLElement>('.font-preview')!
  expect(preview.style.color).toBe('rgb(18, 52, 86)')
  expect(preview.style.textTransform).toBe('uppercase')
  expect(preview.style.opacity).toBe('0.5')
  expect(preview.style.textDecoration).toContain('double')
  tab(target, 1)
  expect(input(target, 'Bypt', 0).disabled).toBe(true)
  pick(target, 'Spacing', 'condensed')
  type(input(target, 'Bypt', 0), '1.5')
  pick(target, 'Position', 'raised')
  pick(target, 'Position', 'lowered')
  type(input(target, 'Bypt', 1), '2.5')
  click(input(target, 'Kerning for fonts'))
  type(target.querySelector('input[aria-label="Kerning for fonts"]')!, '12')
  // docs: the character-spacing fields show % and pt inside; a value past the range clamps
  const scale = input(target, 'Scale')
  expect(document.getElementById(scale.getAttribute('aria-describedby')!)?.textContent).toBe('%')
  type(scale, '900')
  flushSync(() => scale.blur())
  expect(scale.value).toBe('600')
  expect(preview.querySelector('span')!.style.verticalAlign).toBe('-2.5pt')
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(attrs(editor)).toMatchObject({
    color: '123456',
    sizeHalfPoints: 28,
    caps: 'all',
    dstrike: true,
    vanish: true,
    vanishOwn: true,
    vertAlign: 'subscript',
    charScalePct: 600,
    charSpacingTwips: -30,
    positionHalfPoints: -5,
    kernHalfPoints: 24,
  })
  expect(editor.isActive('underline')).toBe(true)
  expect(editor.isActive('strike')).toBe(true)
})

it('Svelte Font dialog keeps local and document fonts and localized size choices', async () => {
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'Target',
            marks: [
              {
                type: 'docTextStyle',
                attrs: { fontAscii: 'Document Only', font: 'EA Document', sizeHalfPoints: 27 },
              },
            ],
          },
        ],
      },
    ],
  })
  const view = font(editor)
  const fields = view.target.querySelectorAll<HTMLElement>('.gs-dd-btn')
  click(fields[0])
  await fontRow(view.target, 'Arial')
  expect(view.target.querySelectorAll('[role="option"][data-font-family="Arial"]')).toHaveLength(1)
  // the document's own fonts, though not installed, at the end of the list
  const search = view.target.querySelector<HTMLInputElement>('.font-field-pop input')!
  flushSync(() => {
    search.value = 'document'
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(
    [...view.target.querySelectorAll('[data-group="document"]')].map((row) =>
      row.getAttribute('data-font-family'),
    ),
  ).toEqual(['Document Only', 'EA Document'])
  key(document.activeElement!, 'Escape')
  await pickFont(view.target, translate('en', 'ribbonFontLatin'), 'Lato')
  await pickFont(view.target, translate('en', 'ribbonFontEastAsia'), 'Arial')
  flushSync(() => {
    view.props.lang = 'zh'
  })
  // docs: the font size field shows its unit; the list keeps the named sizes
  expect(fields[3].querySelector('.gs-dd-value')!.textContent).toBe('13.5')
  const unit = fields[3].querySelector<HTMLElement>('.gs-dd-unit')!
  expect(unit.textContent).toBe('pt')
  expect(fields[3].getAttribute('aria-describedby')).toBe(unit.id)
  pick(view.target, translate('zh', 'appFontSizeLabel'), '三号')
  expect(fields[3].querySelector('.gs-dd-value')!.textContent).toBe('16')
  click(view.target.querySelector('.gladoffice-dialog-primary')!)
  expect(attrs(editor)).toMatchObject({
    fontAscii: 'Lato',
    font: 'Arial',
    eastAsiaFont: 'Arial',
    sizeHalfPoints: 32,
  })
})

it('Font dialog font fields pick through the shared picker and Escape closes only the picker', async () => {
  const editor = makeEditor()
  const onClose = vi.fn()
  const view = render(FontDialog, { editor, onClose, lang: 'en' })
  const latin = view.target.querySelector<HTMLButtonElement>(
    `.gs-dd-btn[aria-label="${translate('en', 'ribbonFontLatin')}"]`,
  )!
  latin.focus()
  key(latin, 'ArrowDown')
  expect(latin.getAttribute('aria-expanded')).toBe('true')
  // the picker's search box takes focus and filters
  const search = view.target.querySelector<HTMLInputElement>('.font-field-pop input')!
  expect(document.activeElement).toBe(search)
  flushSync(() => {
    search.value = 'lato'
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await fontRow(view.target, 'Lato')
  key(search, 'ArrowDown')
  key(search, 'Enter')
  // a pick closes the picker and returns focus to the field
  expect(latin.getAttribute('aria-expanded')).toBe('false')
  expect(latin.getAttribute('data-value')).toBe('Lato')
  expect(document.activeElement).toBe(latin)
  // Escape closes the picker, not the dialog
  key(latin, 'Enter')
  key(document.activeElement!, 'Escape')
  expect(latin.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(latin)
  expect(onClose).not.toHaveBeenCalled()
  click(view.target.querySelector('.gladoffice-dialog-primary')!)
  expect(attrs(editor).fontAscii).toBe('Lato')
})

it("Font dialog lists every device font only from the picker's own click and asks again after a denial", async () => {
  const query = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Gesture required', 'SecurityError'))
    .mockResolvedValueOnce([{ family: 'Gesture Font' }])
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  const view = font()
  click(view.target.querySelector<HTMLButtonElement>('.gs-dd-btn')!)
  await fontRow(view.target, 'Arial')
  // opening the field never asks
  expect(query).not.toHaveBeenCalled()
  const listAll = () => view.target.querySelector<HTMLElement>('[data-font-list-all]')!
  click(listAll())
  expect(query).toHaveBeenCalledOnce()
  await new Promise((resolve) => setTimeout(resolve, 0))
  // the denial is not remembered
  click(listAll())
  expect(query).toHaveBeenCalledTimes(2)
  click(await fontRow(view.target, 'Gesture Font'))
  click(view.target.querySelector('.gladoffice-dialog-primary')!)
  expect(attrs(view.editor).fontAscii).toBe('Gesture Font')
})

it('Svelte Paragraph dialog retains all spacing, indent and pagination controls', () => {
  setMeasurementUnit('in')
  const { editor, target } = paragraph()
  const before = editor.state.doc.toJSON()
  for (const choice of ['oneHalf', 'double', 'multiple', 'atLeast', 'exact', 'single'])
    pick(target, 'Line spacing', choice)
  pick(target, 'Line spacing', 'multiple')
  expect(input(target, 'At×').value).toBe('3')
  type(input(target, 'At×'), '2.75')
  pick(target, 'Line spacing', 'exact')
  type(input(target, 'Atpt'), '18.5')
  type(input(target, 'Left indent'), '-0.25 in')
  type(input(target, 'Right indent'), '1 cm')
  pick(target, 'Special', 'firstLine')
  pick(target, 'Special', 'hanging')
  type(input(target, 'By'), '0.75 in')
  type(input(target, 'Space beforept'), '12')
  type(input(target, 'Space afterpt'), '6')
  click(input(target, "Don't add space between paragraphs of the same style"))
  tab(target, 1)
  for (const field of target.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
    click(field)
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.firstChild!.attrs).toMatchObject({
    lineRule: 'exact',
    lineRawTwips: 370,
    indentLeft: -360,
    indentRight: 567,
    indentFirstLine: -1080,
    spaceBefore: 240,
    spaceAfter: 120,
    contextualSpacing: true,
    widowControl: false,
    keepNext: true,
    keepLines: true,
    suppressLineNumbers: true,
    pageBreakBefore: true,
  })
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(before)
})

it('Svelte Paragraph dialog respects inherited flags, RTL and locked outline levels', () => {
  const styles = new Map<string, StyleInfo>([
    [
      'Custom',
      {
        styleId: 'Custom',
        name: 'Custom',
        type: 'paragraph',
        display: { keepNext: true, keepLines: true, widowControl: false, contextualSpacing: true },
      },
    ],
  ])
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docHeading',
        attrs: { styleId: 'Custom', level: 2, bidi: true },
        content: [{ type: 'text', text: 'Target' }],
      },
    ],
  })
  const { target } = paragraph(editor, styles)
  expect(
    target.querySelector('.gs-dd-btn[aria-label="Alignment"]')!.getAttribute('data-value'),
  ).toBe('right')
  expect(
    target.querySelector<HTMLButtonElement>('.gs-dd-btn[aria-label="Outline level"]')!.disabled,
  ).toBe(true)
  expect(input(target, "Don't add space between paragraphs of the same style").checked).toBe(true)
  tab(target, 1)
  expect(input(target, 'Keep with next').checked).toBe(true)
  expect(input(target, 'Keep lines together').checked).toBe(true)
  expect(input(target, 'Widow/Orphan control').checked).toBe(false)
  click(target.querySelector('.gladoffice-dialog-primary')!)
  expect(editor.state.doc.firstChild!.attrs).toMatchObject({
    styleId: 'Custom',
    level: 2,
    align: null,
    keepNext: null,
    keepLines: null,
    widowControl: null,
  })
})

for (const kind of ['font', 'paragraph'] as const) {
  it(`Svelte ${kind} dialog protects the active textbox selection and keeps Undo isolated`, () => {
    const owner = makeEditor()
    const sub = makeEditor(undefined, true)
    sub.commands.setTextSelection(3)
    sub.commands.insertContent('x')
    sub.commands.selectAll()
    const initial = sub.state.doc.toJSON()
    setActiveSubEditor(sub)
    const view = kind === 'font' ? font(owner) : paragraph(owner)
    const selection = sub.state.selection
    if (kind === 'font') click(input(view.target, 'Small caps'))
    else pick(view.target, 'Alignment', 'center')
    click(view.target.querySelector('.gladoffice-dialog-primary')!)
    expect(sub.state.doc.toJSON()).not.toEqual(initial)
    expect(sub.state.selection.eq(selection)).toBe(true)
    expect(owner.state.doc.textContent).toBe('Target')
    expect(owner.state.doc.firstChild!.attrs.align).toBeNull()
    expect(owner.state.doc.firstChild!.firstChild!.marks).toHaveLength(0)
    flushSync(() => sub.commands.undo())
    expect(sub.state.doc.toJSON()).toEqual(initial)
    flushSync(() => sub.commands.undo())
    expect(sub.state.doc.textContent).toBe('Target')
  })
  for (const change of [
    'canEdit',
    'editorReadonly',
    'ownerReadonly',
    'selection',
    'document',
    'activeEditor',
    'destroyed',
  ] as const) {
    it(`Svelte ${kind} dialog rejects late ${change} writes`, () => {
      const owner = makeEditor()
      const sub = makeEditor(undefined, true)
      setActiveSubEditor(sub)
      const view = kind === 'font' ? font(owner) : paragraph(owner)
      if (kind === 'font') click(input(view.target, 'Small caps'))
      else pick(view.target, 'Alignment', 'center')
      const ok = view.target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
      let before: JSONContent
      flushSync(() => {
        if (change === 'canEdit') view.props.canEdit = false
        else if (change === 'editorReadonly') sub.setEditable(false)
        else if (change === 'ownerReadonly') owner.setEditable(false)
        else if (change === 'selection') sub.commands.setTextSelection(2)
        else if (change === 'document') sub.commands.insertContent('changed')
        else if (change === 'activeEditor') setActiveSubEditor(null)
        else sub.destroy()
        before = sub.state.doc.toJSON()
        // Submit before Svelte updates the disabled DOM attribute.
        ok.click()
      })
      expect(ok.disabled).toBe(true)
      click(ok)
      key(view.target.querySelector('input')!, 'Enter')
      expect(sub.state.doc.toJSON()).toEqual(before!)
      expect(view.props.onClose).not.toHaveBeenCalled()
    })
  }
}

it('Svelte format dialogs preserve drafts and focus in all 21 languages', () => {
  const fontView = font()
  const paraView = paragraph()
  tab(fontView.target, 1)
  const scale = input(fontView.target, 'Scale')
  type(scale, '125')
  const indent = input(paraView.target, 'Left indent')
  type(indent, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      fontView.props.lang = lang
      paraView.props.lang = lang
    })
    expect(document.activeElement).toBe(indent)
    expect(indent.value).toBe('2.')
    expect(scale.value).toBe('125')
    expect(fontView.target.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
      translate(lang, 'appFontDialogTitle'),
    )
    expect(paraView.target.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
      translate(lang, 'appParagraph'),
    )
  }
})

it('Svelte format dropdowns retain keyboard navigation and local Escape dismissal', async () => {
  const editor = makeEditor()
  const launcher = document.body.appendChild(document.createElement('button'))
  const onClose = vi.fn()
  const view = render(FontDialog, { editor, onClose, returnFocus: launcher, lang: 'en' })
  const trigger = view.target.querySelector<HTMLButtonElement>(
    '.gs-dd-btn[aria-label="Font style"]',
  )!
  trigger.focus()
  key(trigger, 'ArrowDown')
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  key(trigger, 'End')
  expect(view.target.querySelector('.gs-dd-item.active')!.getAttribute('data-value')).toBe(
    'boldItalic',
  )
  key(trigger, 'Home')
  key(trigger, 'ArrowDown')
  key(trigger, 'Enter')
  expect(trigger.getAttribute('data-value')).toBe('italic')
  expect(document.activeElement).toBe(trigger)
  key(trigger, 'Enter')
  key(trigger, 'Escape')
  expect(onClose).not.toHaveBeenCalled()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  const first = view.target.querySelector<HTMLElement>('[role="tab"]')!
  first.focus()
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect(view.target.querySelector('dialog')!.open).toBe(true)
  key(first, 'Escape')
  expect(onClose).toHaveBeenCalledOnce()
  await view.dispose()
  expect(document.activeElement).toBe(launcher)
})

it('Svelte dropdown reconciles changed options and skips disabled choices', () => {
  const pick = vi.fn()
  const view = render(Dropdown, {
    value: 'b',
    options: [
      { value: 'a', label: 'A', disabled: true },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C' },
    ],
    ariaLabel: 'Choice',
    onPick: pick,
  })
  const trigger = view.target.querySelector('button')!
  key(trigger, 'Enter')
  key(trigger, 'Home')
  expect(view.target.querySelector('.active')!.getAttribute('data-value')).toBe('b')
  flushSync(() => {
    view.props.options = [
      { value: 'a', label: 'A', disabled: true },
      { value: 'c', label: 'C' },
    ]
  })
  key(trigger, 'Enter')
  expect(pick).toHaveBeenCalledExactlyOnceWith('c')
})

for (const kind of ['font', 'paragraph'] as const) {
  it(`Svelte ${kind} dialog changes only selected table cells`, () => {
    const cell = (text: string) => ({
      type: 'docTableCell',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
    })
    const editor = makeEditor({
      type: 'doc',
      content: [
        {
          type: 'docTable',
          content: [
            { type: 'docTableRow', content: [cell('A'), cell('B')] },
            { type: 'docTableRow', content: [cell('C'), cell('D')] },
          ],
        },
      ],
    })
    const positions: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell') positions.push(pos)
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(
        CellSelection.create(editor.state.doc, positions[0], positions[2]),
      ),
    )
    const before = editor.state.doc.toJSON()
    const view = kind === 'font' ? font(editor) : paragraph(editor)
    if (kind === 'font') click(input(view.target, 'Small caps'))
    else pick(view.target, 'Alignment', 'center')
    click(view.target.querySelector('.gladoffice-dialog-primary')!)
    const values: Record<string, unknown> = {}
    editor.state.doc.descendants((node) => {
      if (kind === 'paragraph' && node.type.name === 'docParagraph')
        values[node.textContent] = node.attrs.align
      else if (kind === 'font' && node.isText)
        values[node.text!] =
          node.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs.caps ?? null
    })
    expect(values).toEqual({
      A: kind === 'font' ? 'small' : 'center',
      B: null,
      C: kind === 'font' ? 'small' : 'center',
      D: null,
    })
    flushSync(() => editor.commands.undo())
    expect(editor.state.doc.toJSON()).toEqual(before)
  })
}

it('Svelte dropdown leaves callback-directed focus intact', () => {
  const editor = makeEditor()
  const view = render(Dropdown, {
    value: 'a',
    options: [{ value: 'a', label: 'A' }],
    ariaLabel: 'Choice',
    onPick: () => editor.view.dom.focus(),
  })
  click(view.target.querySelector('button')!)
  click(view.target.querySelector('.gs-dd-item')!)
  expect(document.activeElement).toBe(editor.view.dom)
})

it("a dialog dropdown's option click does not reach its trigger through the label", () => {
  const pick = vi.fn()
  const view = render(Dropdown, {
    value: 'a',
    options: [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ],
    ariaLabel: 'Choice',
    onPick: pick,
  })
  click(view.target.querySelector('button')!)
  const press = new MouseEvent('click', { bubbles: true, cancelable: true })
  flushSync(() => view.target.querySelector('.gs-dd-item[data-value="b"]')!.dispatchEvent(press))
  expect(pick).toHaveBeenCalledExactlyOnceWith('b')
  // a cancelled click is one a <label> around the dropdown never passes on (Safari does)
  expect(press.defaultPrevented).toBe(true)
})

it('a click in the open font picker does not reach the field through its label', async () => {
  const view = font()
  const latin = view.target.querySelector<HTMLButtonElement>(
    `.gs-dd-btn[aria-label="${translate('en', 'ribbonFontLatin')}"]`,
  )!
  click(latin)
  const row = await fontRow(view.target, 'Arial')
  // a non-control inside the field's <label>: the label would click the field
  click(row.parentElement!)
  expect(latin.getAttribute('aria-expanded')).toBe('true')
})

it('Docs font dialogs list the Office families always and an uninstalled font only when the document uses it', async () => {
  /** The groups the open picker lists `family` in, found through its search box. */
  const groupsOf = async (target: HTMLElement, family: string) => {
    const search = target.querySelector<HTMLInputElement>('.font-field-pop input')!
    flushSync(() => {
      search.value = family
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    return [
      ...target.querySelectorAll<HTMLElement>(`[role="option"][data-font-family="${family}"]`),
    ].map((row) => row.dataset.group)
  }
  const openLatin = async (target: HTMLElement) => {
    click(
      target.querySelector<HTMLElement>(
        `.gs-dd-btn[aria-label="${translate('en', 'ribbonFontLatin')}"]`,
      )!,
    )
    // the probe has run: the installed Arial is listed
    await fontRow(target, 'Arial')
  }
  // only Arial is installed among the common families the probe asks for
  const plain = font()
  await openLatin(plain.target)
  expect(await groupsOf(plain.target, 'Arial')).toEqual(['device'])
  // the Office families with metric-compatible faces are always listed (fonts.md, Two
  // groups); another uninstalled font is not
  for (const family of ['Calibri', 'Cambria', 'Times New Roman'])
    expect(await groupsOf(plain.target, family)).toEqual(['gladoffice'])
  expect(await groupsOf(plain.target, 'Aptos')).toEqual([])
  await plain.dispose()

  // a document in Calibri and Aptos: Calibri draws everywhere, Aptos is listed apart as
  // a font this device lacks
  const run = (text: string, fontAscii: string) => ({
    type: 'text',
    text,
    marks: [{ type: 'docTextStyle', attrs: { fontAscii } }],
  })
  const used = font(
    makeEditor({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [run('Calibri text', 'Calibri'), run(' and Aptos text', 'Aptos')],
        },
      ],
    }),
  )
  await openLatin(used.target)
  expect(await groupsOf(used.target, 'Calibri')).toEqual(['gladoffice'])
  expect(used.target.querySelector('[data-font-family="Calibri"]')!.getAttribute('title')).toBe(
    null,
  )
  expect(await groupsOf(used.target, 'Aptos')).toEqual(['document'])
  expect(used.target.querySelector('[data-font-family="Aptos"]')!.getAttribute('title')).toBe(
    translate('en', 'fontPickerUnavailable'),
  )
})
