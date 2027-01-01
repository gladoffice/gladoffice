// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { pickMoreColor } from './helpers/more-colors'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { subscribeEditorChanges } from '../src/web-svelte/subscribe-editor-changes'
import ParagraphGroup from '../src/web-svelte/ParagraphGroup.svelte'
import type { ParagraphGroupProps } from '../src/renderer/paragraph-group'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import {
  bulletPresetLevels,
  numberPresetLevels,
  recentListPresets as readRecentListPresets,
} from '../src/renderer/list-presets'

vi.mock('react', () => {
  throw new Error('Svelte Paragraph must not import React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0)) await dispose()
  localStorage.clear()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})
function editor(sub = false) {
  const result = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: sub ? textboxSubExtensions : editorExtensions,
    content: '<p>First paragraph</p><p>Second paragraph</p>',
    // jsdom has no layout: a focus's scroll that lands while a test awaits a lazy part would throw
    editorProps: { handleScrollToSelection: () => true },
  })
  disposers.push(() => result.destroy())
  return result
}
function ui() {
  const props: ParagraphGroupProps = createComponentProps({
    editor: editor(),
    lang: 'en',
    hasDoc: true,
    canEdit: true,
    documentKey: 'first',
    blocks: [],
    dropdown: null,
    setDropdown: (updater: (previous: string | null) => string | null) => {
      props.dropdown = updater(props.dropdown)
    },
    allocateNumId: vi.fn(() => 'new-id'),
    createListDef: vi.fn(() => 'preset-id'),
    onListDialog: vi.fn(),
    onParagraphDialog: vi.fn(),
    showMarks: false,
    onShowMarks: vi.fn((visible: boolean) => {
      props.showMarks = visible
    }),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(ParagraphGroup, { target, props })
  const dispose = () => unmount(component)
  disposers.unshift(dispose)
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === translate(props.lang, key),
    )!
  const click = async (key: StringKey) => {
    button(key).click()
    await tick()
  }
  const menu = async (id: string) => {
    target.querySelector<HTMLButtonElement>(`[data-paragraph-menu="${id}"]`)!.click()
    await tick()
  }
  const item = (text: string) =>
    [...target.querySelectorAll<HTMLButtonElement>('[data-rb-panel] button')].find(
      (b) => b.textContent?.trim() === text,
    )!
  return { props, target, button, click, menu, item, dispose }
}
function separate(owner: Editor) {
  owner.view.dispatch(closeHistory(owner.state.tr))
}

it('Docs Paragraph toggles lists with reused and allocated numbering and undo', async () => {
  const v = ui(),
    owner = v.props.editor
  await v.click('ribbonBullets')
  expect(owner.getAttributes('docListItem')).toMatchObject({
    kind: 'bullet',
    numId: 'new-id',
    ilvl: 0,
  })
  expect(v.props.allocateNumId).toHaveBeenCalledWith('bullet')
  owner.commands.undo()
  expect(owner.isActive('docParagraph')).toBe(true)
  owner.commands.redo()
  expect(owner.isActive('docListItem')).toBe(true)
  separate(owner)
  await v.click('ribbonBullets')
  expect(owner.isActive('docParagraph')).toBe(true)
  v.props.blocks = [
    { type: 'listItem', list: { kind: 'ordered', numId: 'existing', ilvl: 0 } },
  ] as ParagraphGroupProps['blocks']
  await v.click('ribbonNumbering')
  expect(owner.getAttributes('docListItem').numId).toBe('existing')
  expect(v.props.allocateNumId).toHaveBeenCalledTimes(1)
})

it('Docs Paragraph galleries retain libraries recent document presets and levels', async () => {
  const v = ui(),
    owner = v.props.editor
  v.props.recentListPresets = {
    bullets: [bulletPresetLevels('✓')],
    numbers: [numberPresetLevels('decimal', '%1)')],
    multi: [numberPresetLevels('decimal', '%1.')],
  }
  v.props.documentListPresets = {
    bullets: [bulletPresetLevels('★')],
    numbers: [numberPresetLevels('upperRoman', '%1.')],
    multi: [bulletPresetLevels('◇')],
  }
  await v.menu('bulletLib')
  expect(v.target.querySelectorAll('.list-gallery-glyph')).toHaveLength(8)
  expect(v.target.querySelectorAll('.list-gallery-level:disabled')).toHaveLength(9)
  v.item('✓').click()
  await tick()
  expect(readRecentListPresets('bullets')[0]?.[0]?.lvlText).toBe('✓')
  await v.menu('bulletLib')
  v.item('4').click()
  await tick()
  expect(owner.getAttributes('docListItem').ilvl).toBe(3)
  await v.menu('numberLib')
  expect(v.target.querySelectorAll('.list-gallery-preview')).toHaveLength(10)
  v.target.querySelector<HTMLButtonElement>('.list-gallery-preview')!.click()
  await tick()
  expect(owner.getAttributes('docListItem')).toMatchObject({ kind: 'ordered', ilvl: 3 })
  await v.menu('multiLib')
  // the multilevel library loads with its gallery: the gallery's own import settles first
  await import('../src/renderer/multilevel-library')
  await tick()
  expect(v.target.querySelectorAll('.list-gallery-card-multi')).toHaveLength(10)
  v.target.querySelector<HTMLButtonElement>('.list-gallery-card-multi')!.click()
  await tick()
  expect(readRecentListPresets('multi')).toHaveLength(1)
  await v.menu('numberLib')
  await v.click('ribbonListNone')
  expect(owner.isActive('docParagraph')).toBe(true)
  vi.mocked(v.props.createListDef!).mockReturnValue(null)
  await v.menu('bulletLib')
  v.item('■').click()
  await tick()
  expect(owner.isActive('docParagraph')).toBe(true)
  expect(readRecentListPresets('bullets')[0]?.[0]?.lvlText).toBe('✓')
})

it('Docs Paragraph delegates every list and paragraph dialog', async () => {
  const v = ui()
  for (const [menu, key, kind] of [
    ['bulletLib', 'ribbonDefineNewBullet', 'bullet'],
    ['numberLib', 'ribbonDefineNewNumber', 'number'],
    ['multiLib', 'ribbonDefineNewList', 'multi'],
  ] as const) {
    await v.menu(menu)
    const item = [...v.target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === `${translate('en', key)}…`,
    )!
    item.click()
    await tick()
    expect(v.props.onListDialog).toHaveBeenLastCalledWith(kind, expect.any(HTMLButtonElement))
    expect(v.props.dropdown).toBeNull()
  }
  await v.menu('numberLib')
  expect(v.item(`${translate('en', 'ribbonSetNumberingValue')}…`).disabled).toBe(true)
  await v.menu('numberLib')
  await v.click('ribbonNumbering')
  await v.menu('numberLib')
  v.item(`${translate('en', 'ribbonSetNumberingValue')}…`).click()
  await tick()
  expect(v.props.onListDialog).toHaveBeenLastCalledWith('value', expect.any(HTMLButtonElement))
  await v.menu('spacing')
  await v.click('ribbonLineSpacingOptions')
  expect(v.props.onParagraphDialog).toHaveBeenCalledWith(expect.any(HTMLButtonElement))
})

it('Docs Paragraph applies all spacing multiples and before after toggles', async () => {
  const v = ui(),
    owner = v.props.editor
  owner.commands.selectAll()
  for (const multiple of [1, 1.15, 1.5, 2, 2.5, 3]) {
    owner.commands.updateAttributes('docParagraph', {
      lineRule: 'exact',
      lineRawTwips: 400,
      indentRight: 720,
    })
    separate(owner)
    await v.menu('spacing')
    v.item(String(multiple).includes('.') ? String(multiple) : `${multiple}.0`).click()
    await tick()
    owner.state.doc.forEach((node) =>
      expect(node.attrs).toMatchObject({
        lineSpacing: multiple,
        lineRule: null,
        lineRawTwips: null,
        indentRight: 720,
      }),
    )
    owner.commands.undo()
    expect(owner.state.doc.firstChild?.attrs.lineRule).toBe('exact')
    owner.commands.redo()
  }
  for (const side of ['Before', 'After'] as const) {
    await v.menu('spacing')
    await v.click(`ribbonAddSpace${side}`)
    expect(owner.state.doc.firstChild?.attrs[`space${side}`]).toBe(240)
    expect(owner.state.doc.firstChild?.attrs[`space${side}Auto`]).toBeNull()
    await v.menu('spacing')
    await v.click(`ribbonRemoveSpace${side}`)
    expect(owner.state.doc.firstChild?.attrs[`space${side}`]).toBe(0)
  }
})

it('Docs Paragraph shading and every border choice preserve unrelated attributes', async () => {
  const v = ui(),
    owner = v.props.editor
  owner.commands.updateAttributes('docParagraph', { indentLeft: 720 })
  await v.menu('shading')
  v.target.querySelector<HTMLButtonElement>('.gcp-swatch[title]')!.click()
  await tick()
  expect(owner.getAttributes('docParagraph').shadingFill).toBe('FFFFFF')
  await v.menu('shading')
  await v.click('ribbonNoColor')
  expect(owner.getAttributes('docParagraph').shadingFill).toBeNull()
  await v.menu('shading')
  await pickMoreColor(v.target, '#123456')
  await tick()
  expect(owner.getAttributes('docParagraph').shadingFill).toBe('123456')
  for (const [key, borders] of [
    ['ribbonBorderBottom', 'b'],
    ['ribbonBorderTop', 't'],
    ['ribbonBorderLeft', 'l'],
    ['ribbonBorderRight', 'r'],
    ['ribbonBorderBox', 'tblr'],
    ['ribbonNoBorders', null],
  ] as const) {
    separate(owner)
    const before = owner.getJSON()
    await v.menu('borders')
    await v.click(key)
    expect(owner.getAttributes('docParagraph')).toMatchObject({
      borders,
      shadingFill: '123456',
      indentLeft: 720,
    })
    owner.commands.undo()
    expect(owner.getJSON()).toEqual(before)
    owner.commands.redo()
    expect(owner.getAttributes('docParagraph').borders).toBe(borders)
  }
})

it('Docs Paragraph shows the alignment of the style where the paragraph names none', async () => {
  const v = ui(),
    owner = v.props.editor
  owner.storage.listNumbering.styles = new Map([
    ['Title', { styleId: 'Title', name: 'Title', type: 'paragraph', display: { align: 'center' } }],
  ]) as never
  owner.commands.updateAttributes('docParagraph', { styleId: 'Title' })
  flushSync()
  const pressed = (key: StringKey) => v.button(key).getAttribute('aria-pressed')
  expect([pressed('ribbonAlignLeftTip'), pressed('ribbonAlignCenterTip')]).toEqual([
    'false',
    'true',
  ])
  owner.commands.updateAttributes('docParagraph', { align: 'right' })
  flushSync()
  expect(pressed('ribbonAlignRightTip')).toBe('true')
})

it('Docs Paragraph shares alignment direction indentation and marks commands', async () => {
  const v = ui(),
    owner = v.props.editor
  for (const [key, align] of [
    ['ribbonAlignLeftTip', 'left'],
    ['ribbonAlignCenterTip', 'center'],
    ['ribbonAlignRightTip', 'right'],
    ['ribbonJustifyTip', 'justify'],
  ] as const) {
    await v.click(key)
    expect(owner.getAttributes('docParagraph').align).toBe(align === 'left' ? null : align)
    expect(v.button(key).getAttribute('aria-pressed')).toBe('true')
  }
  await v.click('ribbonIncreaseIndent')
  expect(owner.getAttributes('docParagraph').indentLeft).toBe(720)
  await v.click('ribbonDecreaseIndent')
  expect(owner.getAttributes('docParagraph').indentLeft).toBeNull()
  expect(v.button('ribbonDirRtlTip')).toBeUndefined()
  v.props.lang = 'ar'
  await tick()
  await v.click('ribbonDirRtlTip')
  expect(owner.getAttributes('docParagraph').bidi).toBe(true)
  // the indent arrows show where the text goes: the paragraph's direction, not the interface's
  const turned = () => !!v.button('ribbonIncreaseIndent').querySelector('.mirrored')
  expect(turned()).toBe(true)
  await v.click('ribbonDirLtrTip')
  expect(owner.getAttributes('docParagraph').bidi).toBe(false)
  expect(turned()).toBe(false)
  await v.click('ribbonShowMarks')
  expect(v.props.onShowMarks).toHaveBeenLastCalledWith(true)
})

it('Docs Paragraph routes supported formatting into the active sub-editor', async () => {
  const v = ui(),
    sub = editor(true),
    before = v.props.editor.getJSON()
  setActiveSubEditor(sub)
  await tick()
  for (const key of [
    'ribbonBullets',
    'ribbonNumbering',
    'ribbonMultilevelTip',
    'ribbonIncreaseIndent',
  ] as const)
    expect(v.button(key).disabled).toBe(true)
  await v.click('ribbonAlignCenterTip')
  await v.menu('spacing')
  v.item('2.0').click()
  await tick()
  await v.menu('spacing')
  await v.click('ribbonAddSpaceBefore')
  await v.menu('spacing')
  expect(v.button('ribbonRemoveSpaceBefore')).toBeTruthy()
  await v.menu('spacing')
  await v.menu('borders')
  await v.click('ribbonBorderBox')
  expect(sub.getAttributes('docParagraph')).toMatchObject({
    align: 'center',
    lineSpacing: 2,
    spaceBefore: 240,
    borders: 'tblr',
  })
  expect(v.props.editor.getJSON()).toEqual(before)
  sub.commands.undo()
  expect(sub.getAttributes('docParagraph').borders).toBeNull()
})

it('Docs Paragraph fences read-only missing and destroyed editors', async () => {
  const v = ui(),
    owner = v.props.editor,
    before = owner.getJSON()
  owner.setEditable(false)
  await tick()
  expect(v.button('ribbonBullets').disabled).toBe(true)
  expect(v.button('ribbonShowMarks').disabled).toBe(false)
  await v.click('ribbonShowMarks')
  expect(v.props.showMarks).toBe(true)
  expect(owner.getJSON()).toEqual(before)
  v.props.hasDoc = false
  await tick()
  expect(v.button('ribbonShowMarks').disabled).toBe(true)
  v.props.hasDoc = true
  owner.setEditable(true)
  await tick()
  const sub = editor(true)
  setActiveSubEditor(sub)
  sub.setEditable(false)
  await tick()
  expect(v.button('ribbonAlignCenterTip').disabled).toBe(true)
  setActiveSubEditor(null)
  owner.destroy()
  await tick()
  expect(v.button('ribbonShowMarks').disabled).toBe(true)
})

it.each([
  'document',
  'editor',
  'selection',
  'content',
  'target',
  'permission',
  'editable',
  'destroyed',
] as const)(
  'Docs Paragraph rejects stale menu actions after context changes: %s',
  async (change) => {
    const v = ui(),
      owner = v.props.editor
    await v.menu('spacing')
    const stale = v.item('2.0')
    if (change === 'document') v.props.documentKey = 'other'
    if (change === 'editor') v.props.editor = editor()
    if (change === 'selection') owner.commands.setTextSelection(5)
    if (change === 'content') owner.commands.insertContent('changed')
    if (change === 'target') setActiveSubEditor(editor(true))
    if (change === 'permission') v.props.canEdit = false
    if (change === 'editable') owner.setEditable(false)
    if (change === 'destroyed') owner.destroy()
    const before = owner.getJSON(),
      next = v.props.editor.getJSON()
    stale.click()
    await tick()
    expect(owner.getJSON()).toEqual(before)
    expect(v.props.editor.getJSON()).toEqual(next)
    expect(v.props.dropdown).toBeNull()
  },
)

it('subscribes once per editor and stops refreshing after cleanup', () => {
  const owner = editor()
  const sub = editor(true)
  const refresh = vi.fn()
  const stopOwner = subscribeEditorChanges(owner, owner, refresh)
  owner.commands.setTextSelection(3)
  expect(refresh).toHaveBeenCalledTimes(1)
  stopOwner()

  const stopBoth = subscribeEditorChanges(owner, sub, refresh)
  sub.setEditable(false)
  owner.destroy()
  expect(refresh).toHaveBeenCalledTimes(3)
  stopBoth()
  sub.commands.setTextSelection(3)
  sub.setEditable(true)
  sub.destroy()
  expect(refresh).toHaveBeenCalledTimes(3)
})

it('Docs Paragraph preserves selection keyboard focus and releases listeners', async () => {
  const v = ui(),
    owner = v.props.editor
  owner.commands.setTextSelection({ from: 2, to: 7 })
  const selection = owner.state.selection.toJSON()
  const launcher = v.target.querySelector<HTMLButtonElement>('[data-paragraph-menu=spacing]')!
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  launcher.dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
  launcher.focus()
  launcher.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  await tick()
  await tick()
  expect(document.activeElement).toBe(v.item('1.0'))
  expect(owner.state.selection.toJSON()).toEqual(selection)
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(document.activeElement).toBe(v.button('ribbonLineSpacingOptions'))
  // the arrow keys wrap at both ends
  for (const [key, to] of [
    ['ArrowDown', v.item('1.0')],
    ['ArrowUp', v.button('ribbonLineSpacingOptions')],
  ] as const) {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
    await tick()
    expect(document.activeElement).toBe(to)
  }
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(v.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(launcher)
  const off = vi.spyOn(owner, 'off')
  await v.dispose()
  disposers.shift()
  expect(off).toHaveBeenCalledWith('transaction', expect.any(Function))
  expect(off).toHaveBeenCalledWith('destroy', expect.any(Function))
})

it('Docs Paragraph keeps open controls mounted across all languages', async () => {
  const v = ui()
  await v.menu('spacing')
  const focused = v.item('1.5')
  focused.focus()
  const before = v.props.editor.getJSON()
  for (const code of LANGS) {
    v.props.lang = code
    await tick()
    expect(v.item('1.5')).toBe(focused)
    expect(document.activeElement).toBe(focused)
    expect(v.button('ribbonLineSpacingOptions')).toBeTruthy()
    expect(v.button('ribbonBullets').getAttribute('aria-label')).toBe(
      translate(code, 'ribbonBullets'),
    )
  }
  expect(v.props.editor.getJSON()).toEqual(before)
})

it('Docs Paragraph rejects document replacement inside a numbering allocation callback', async () => {
  const v = ui(),
    original = v.props.editor,
    replacement = editor()
  const first = original.getJSON(),
    second = replacement.getJSON()
  v.props.allocateNumId = () => {
    v.props.editor = replacement
    return 'late-id'
  }
  await v.click('ribbonBullets')
  expect(original.getJSON()).toEqual(first)
  expect(replacement.getJSON()).toEqual(second)
})
it('Docs Paragraph palette retains grid navigation and restores its launcher on Escape', async () => {
  const v = ui()
  await v.menu('shading')
  const first = v.target.querySelector<HTMLButtonElement>('[data-pos="0-0"]')!
  first.focus()
  first.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(document.activeElement).toBe(v.target.querySelector('[data-pos="0-1"]'))
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(v.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(v.target.querySelector('[data-paragraph-menu="shading"]'))
})
